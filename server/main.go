// WeRide realtime location gateway.
//
// Serves WebSocket clients (React Native app) grouped per ride room. Each client
// streams LocationPing frames; the server keeps the latest rider state per room
// and broadcasts a unified GroupLocationUpdate at most once per second.
//
// Setup:
//
//	go mod init github.com/weride/server
//	go get github.com/gorilla/websocket@latest
//	go get github.com/golang-jwt/jwt/v5@latest
//	go get github.com/MicahParks/keyfunc/v3@latest
//	go build -o weride-server .
//	FIREBASE_PROJECT_ID=<project-id> ./weride-server -addr :8080
//
// Client contract (JSON over ws://host/ws?ride_id=<id>&user_id=<id>&token=<firebase-id-token>):
//
//	-> {"ride_id":"r1","user_id":"u1","lat":12.97,"lng":77.59,"bearing":90}
//	<- {"ride_id":"r1","timestamp":"...","riders":[{"user_id":"u1","lat":12.97,"lng":77.59,"bearing":90,"updated_at":"..."}]}
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/MicahParks/keyfunc/v3"
	"github.com/golang-jwt/jwt/v5"
	"github.com/gorilla/websocket"
)

const (
	// broadcastInterval is the room-level tick: one GroupLocationUpdate per room per second.
	broadcastInterval = time.Second
	// userThrottle is the minimum spacing between two accepted pings from the same user.
	userThrottle = time.Second
	// writeWait bounds a single socket write (slow client protection).
	writeWait = 10 * time.Second
	// pongWait is how long we tolerate silence before assuming the client is gone.
	pongWait = 60 * time.Second
	// pingInterval keeps intermediaries from dropping an idle connection.
	pingInterval = 25 * time.Second
	// maxMessageBytes caps inbound frame size (a LocationPing is < 200 bytes).
	maxMessageBytes = 4096
)

// ---------------------------------------------------------------------------
// Wire types
// ---------------------------------------------------------------------------

// LocationPing is the inbound frame a client sends to report its position.
// The JSON names are the wire contract with the React Native client.
type LocationPing struct {
	RideID    string  `json:"ride_id"`
	UserID    string  `json:"user_id"`
	Latitude  float64 `json:"lat"`
	Longitude float64 `json:"lng"`
	Bearing   float64 `json:"bearing"`
}

// RiderState is one rider's last known position inside a room.
type RiderState struct {
	UserID    string    `json:"user_id"`
	Latitude  float64   `json:"lat"`
	Longitude float64   `json:"lng"`
	Bearing   float64   `json:"bearing"`
	UpdatedAt time.Time `json:"updated_at"`
}

// GroupLocationUpdate is the outbound frame: every active rider in one room.
type GroupLocationUpdate struct {
	RideID    string       `json:"ride_id"`
	Timestamp time.Time    `json:"timestamp"`
	Riders    []RiderState `json:"riders"`
}

// ---------------------------------------------------------------------------
// Authentication — Firebase ID tokens
// ---------------------------------------------------------------------------

const (
	// firebaseJWKSURL is Google's public JWK set for Firebase ID tokens (RS256).
	// It is fetched once, cached in memory and refreshed on Google's key rotation.
	firebaseJWKSURL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
	// firebaseIssuerPrefix is the issuer of Firebase ID tokens; the project id is the suffix.
	firebaseIssuerPrefix = "https://securetoken.google.com/"
	// jwksRefreshInterval is how often the cached JWK set is refreshed.
	jwksRefreshInterval = time.Hour
	// jwksFetchTimeout bounds the outbound fetch of Google's keys.
	jwksFetchTimeout = 5 * time.Second
)

// firebaseClaims are the claims of a Firebase ID token that we rely on.
type firebaseClaims struct {
	jwt.RegisteredClaims
	AuthTime         int64  `json:"auth_time"`
	Email            string `json:"email"`
	EmailVerified    bool   `json:"email_verified"`
	SignInProvider   string `json:"sign_in_provider"`
	FirebaseIdentity struct {
		SignInProvider string `json:"sign_in_provider"`
	} `json:"firebase"`
}

// AuthenticatedUser is the verified identity of a rider. It is attached to the
// request context and is the ONLY source of a rider's identity in the gateway:
// the query string is a claim, the token is the proof.
type AuthenticatedUser struct {
	UID            string
	Email          string
	EmailVerified  bool
	SignInProvider string
	AuthTime       time.Time
	Issuer         string
	ExpiresAt      time.Time
}

// tokenVerifier verifies Firebase ID tokens against Google's cached public keys.
// It is immutable after construction and safe for concurrent use.
type tokenVerifier struct {
	projectID string
	keys      keyfunc.Keyfunc
}

// newTokenVerifier builds a verifier for one Firebase project.
//
// The JWK set is cached in memory by keyfunc: a rider's connection never waits
// on an outbound HTTP request (the cache is warmed in the background at startup
// and refreshed on Google's key rotation).
func newTokenVerifier(ctx context.Context, projectID, jwksURL string) (*tokenVerifier, error) {
	if projectID == "" {
		return nil, errors.New("firebase project id is required")
	}
	keys, err := keyfunc.NewDefaultOverrideCtx(ctx, []string{jwksURL}, keyfunc.Override{
		HTTPTimeout:     jwksFetchTimeout,
		RefreshInterval: jwksRefreshInterval,
		RefreshErrorHandlerFunc: func(u string) func(context.Context, error) {
			return func(ctx context.Context, err error) {
				log.Printf("jwks refresh failed for %s: %v", u, err)
			}
		},
	})
	if err != nil {
		return nil, fmt.Errorf("jwks client: %w", err)
	}
	// Warm the cache in the background: the first rider must not pay for it.
	go func() {
		if _, err := keys.Storage().KeyReadAll(ctx); err != nil {
			log.Printf("jwks warm-up failed (will retry on demand): %v", err)
		}
	}()
	return &tokenVerifier{projectID: projectID, keys: keys}, nil
}

// Verify checks the signature, expiry, issuer and audience of a Firebase ID token.
func (v *tokenVerifier) Verify(ctx context.Context, raw string) (*AuthenticatedUser, error) {
	if strings.TrimSpace(raw) == "" {
		return nil, errors.New("token missing")
	}
	claims := &firebaseClaims{}
	token, err := jwt.ParseWithClaims(raw, claims, v.keys.KeyfuncCtx(ctx),
		jwt.WithValidMethods([]string{jwt.SigningMethodRS256.Alg()}),
		jwt.WithAudience(v.projectID),
		jwt.WithIssuer(firebaseIssuerPrefix+v.projectID),
		jwt.WithExpirationRequired(),
	)
	if err != nil {
		return nil, fmt.Errorf("token rejected: %w", err)
	}
	if !token.Valid {
		return nil, errors.New("token invalid")
	}
	if claims.Subject == "" {
		return nil, errors.New("token has no subject")
	}
	provider := claims.SignInProvider
	if provider == "" {
		provider = claims.FirebaseIdentity.SignInProvider
	}
	user := &AuthenticatedUser{
		UID:            claims.Subject,
		Email:          claims.Email,
		EmailVerified:  claims.EmailVerified,
		SignInProvider: provider,
		Issuer:         claims.Issuer,
	}
	if claims.AuthTime > 0 {
		user.AuthTime = time.Unix(claims.AuthTime, 0)
	}
	if claims.ExpiresAt != nil {
		user.ExpiresAt = claims.ExpiresAt.Time
	}
	return user, nil
}

// authContextKey is the (private) context key of the verified identity.
type authContextKey struct{}

// tokenContextKey is the (private) context key of the raw ID token. It is used
// once, right after the upgrade decision, to read the ride's member list from
// Firestore *as the rider* so the security rules (not this server) decide.
type tokenContextKey struct{}

// userFromContext returns the verified identity attached by the middleware.
func userFromContext(ctx context.Context) (*AuthenticatedUser, bool) {
	user, ok := ctx.Value(authContextKey{}).(*AuthenticatedUser)
	return user, ok
}

func tokenFromContext(ctx context.Context) (string, bool) {
	t, ok := ctx.Value(tokenContextKey{}).(string)
	return t, ok && t != ""
}

// requireAuth validates the Firebase ID token before the WebSocket upgrade.
//
// Pipeline: query params -> token verification -> context binding (sub == user_id)
// -> verified user attached to the request context. A failure ends the request
// with 401 BEFORE the upgrade, so an unauthenticated socket is never created.
func (h *Hub) requireAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		query := r.URL.Query()
		rideID := strings.TrimSpace(query.Get("ride_id"))
		userID := strings.TrimSpace(query.Get("user_id"))
		rawToken := strings.TrimSpace(query.Get("token"))

		if rideID == "" || userID == "" {
			http.Error(w, "ride_id and user_id are required", http.StatusBadRequest)
			return
		}
		if rawToken == "" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		if h.verifier == nil {
			// Fail closed: without a verifier nothing can be authenticated.
			log.Printf("ws auth rejected: no token verifier configured")
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		user, err := h.verifier.Verify(r.Context(), rawToken)
		if err != nil {
			log.Printf("ws auth rejected (user_id=%q): %v", userID, err)
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		// Context binding: the token must belong to the rider that claims it,
		// otherwise rider A could ride as rider B with B's valid token.
		if user.UID != userID {
			log.Printf("ws auth rejected: token subject %q does not match user_id %q", user.UID, userID)
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		ctx := context.WithValue(r.Context(), authContextKey{}, user)
		ctx = context.WithValue(ctx, tokenContextKey{}, rawToken)
		next(w, r.WithContext(ctx))
	}
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

// Client is one WebSocket connection. Writes are coalesced: only the newest
// pending payload is kept, so a slow client never blocks the room.
type Client struct {
	conn   *websocket.Conn
	hub    *Hub
	roomID string
	userID string
	// auth is the verified identity of this rider (immutable).
	auth *AuthenticatedUser
	// ctx is the server-scoped lifetime of this connection (the request
	// context is cancelled as soon as the upgrade handler returns).
	ctx context.Context

	mu      sync.Mutex
	pending []byte

	notify   chan struct{} // signals "a newer payload is pending"
	done     chan struct{}
	closeOne sync.Once
}

func newClient(conn *websocket.Conn, hub *Hub, rideID string, auth *AuthenticatedUser, ctx context.Context) *Client {
	if ctx == nil {
		ctx = context.Background()
	}
	userID := ""
	if auth != nil {
		userID = auth.UID
	}
	return &Client{
		conn:   conn,
		hub:    hub,
		roomID: rideID,
		userID: userID,
		auth:   auth,
		ctx:    ctx,
		notify: make(chan struct{}, 1),
		done:   make(chan struct{}),
	}
}

// enqueue stores the newest payload and wakes the writer (non-blocking).
func (c *Client) enqueue(b []byte) {
	c.mu.Lock()
	c.pending = b
	c.mu.Unlock()
	select {
	case c.notify <- struct{}{}:
	default: // a wakeup is already queued; the writer will pick up the newest payload
	}
}

// close tears down the connection exactly once.
func (c *Client) close() {
	c.closeOne.Do(func() {
		close(c.done)
		_ = c.conn.Close()
	})
}

// writePump owns all writes to the socket (gorilla/websocket forbids concurrent writes).
func (c *Client) writePump() {
	ticker := time.NewTicker(pingInterval)
	defer ticker.Stop()
	for {
		select {
		case <-c.done:
			return
		case <-c.notify:
			c.mu.Lock()
			b := c.pending
			c.pending = nil
			c.mu.Unlock()
			if b == nil {
				continue
			}
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if err := c.conn.WriteMessage(websocket.TextMessage, b); err != nil {
				c.close()
				return
			}
		case <-ticker.C:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				c.close()
				return
			}
		}
	}
}

// readPump owns all reads from the socket.
func (c *Client) readPump() {
	defer func() {
		c.hub.unregister(c)
		c.close()
	}()
	c.conn.SetReadLimit(maxMessageBytes)
	_ = c.conn.SetReadDeadline(time.Now().Add(pongWait))
	c.conn.SetPongHandler(func(string) error {
		return c.conn.SetReadDeadline(time.Now().Add(pongWait))
	})
	for {
		_, data, err := c.conn.ReadMessage()
		if err != nil {
			return
		}
		// The server is going down: stop serving this rider.
		if c.ctx.Err() != nil {
			return
		}
		var p LocationPing
		if err := json.Unmarshal(data, &p); err != nil {
			continue // ignore malformed frames
		}
		// Bind the frame to this connection: a client may never report for another ride or user.
		if p.RideID == "" {
			p.RideID = c.roomID
		}
		if p.UserID == "" {
			p.UserID = c.userID
		}
		if p.RideID != c.roomID || p.UserID != c.userID {
			continue
		}
		if p.Latitude < -90 || p.Latitude > 90 || p.Longitude < -180 || p.Longitude > 180 {
			continue
		}
		c.hub.postPing(&p)
	}
}

// ---------------------------------------------------------------------------
// Room
// ---------------------------------------------------------------------------

type roomEvent struct {
	register   *Client
	unregister *Client
	ping       *LocationPing
}

// Room holds the connections and the last known positions of one ride.
type Room struct {
	id string

	events chan roomEvent

	clients  map[string]*Client // userID -> connection (owned by the room goroutine)
	riders   map[string]RiderState
	lastPing map[string]time.Time

	users atomic.Int32  // live client count, kept in sync with Hub
	done  chan struct{} // closed when the room is dropped
}

func newRoom(id string) *Room {
	return &Room{
		id:       id,
		events:   make(chan roomEvent, 256),
		done:     make(chan struct{}),
		clients:  make(map[string]*Client),
		riders:   make(map[string]RiderState),
		lastPing: make(map[string]time.Time),
	}
}

// run is the single goroutine that mutates room state; no locks are needed inside.
func (r *Room) run() {
	ticker := time.NewTicker(broadcastInterval)
	defer ticker.Stop()
	dirty := false
	var sender string

	for {
		select {
		case <-r.done:
			for _, c := range r.clients {
				c.close()
			}
			return

		case ev := <-r.events:
			switch {
			case ev.register != nil:
				// A reconnecting user replaces the stale socket for the same id.
				if old, ok := r.clients[ev.register.userID]; ok && old != ev.register {
					old.close()
				}
				r.clients[ev.register.userID] = ev.register
			case ev.unregister != nil:
				if cur, ok := r.clients[ev.unregister.userID]; ok && cur == ev.unregister {
					delete(r.clients, ev.unregister.userID)
					delete(r.riders, ev.unregister.userID) // drop the stale position
					delete(r.lastPing, ev.unregister.userID)
				}
			case ev.ping != nil:
				p := ev.ping
				// Per-user throttle: never forward more than one ping per user per second.
				if last, ok := r.lastPing[p.UserID]; ok && time.Since(last) < userThrottle {
					continue
				}
				r.lastPing[p.UserID] = time.Now()
				r.riders[p.UserID] = RiderState{
					UserID:    p.UserID,
					Latitude:  p.Latitude,
					Longitude: p.Longitude,
					Bearing:   p.Bearing,
					UpdatedAt: time.Now(),
				}
				dirty = true
				sender = p.UserID
			}

		case <-ticker.C:
			if !dirty {
				continue
			}
			dirty = false
			r.broadcast(sender)
			sender = ""
		}
	}
}

// broadcast sends the current room snapshot to every client except the pinger.
func (r *Room) broadcast(sender string) {
	riders := make([]RiderState, 0, len(r.riders))
	for _, s := range r.riders {
		riders = append(riders, s)
	}
	payload, err := json.Marshal(GroupLocationUpdate{
		RideID:    r.id,
		Timestamp: time.Now().UTC(),
		Riders:    riders,
	})
	if err != nil {
		return
	}
	for userID, c := range r.clients {
		if userID == sender {
			continue
		}
		c.enqueue(payload)
	}
}

// ---------------------------------------------------------------------------
// Hub
// ---------------------------------------------------------------------------

// Hub owns the ride rooms and the client lifecycle.
type Hub struct {
	mu    sync.Mutex
	rooms map[string]*Room
	// verifier checks the Firebase ID token of every incoming connection.
	verifier *tokenVerifier
	// projectID is the Firebase project whose Firestore holds the member lists.
	projectID string
	// ctx is the server lifetime; connections stop when it is cancelled.
	ctx context.Context

	// members caches ride -> member ids so a reconnect storm is one read per
	// ride per minute, not one read per socket.
	membersMu sync.Mutex
	members   map[string]*memberEntry
}

type memberEntry struct {
	ids map[string]bool
	exp time.Time
}

const (
	membershipTTL   = time.Minute
	membershipLimit = 4096 // rides cached before the map is reset
)

// firestoreBaseURL is a variable so tests can point it at a stub.
var firestoreBaseURL = "https://firestore.googleapis.com/v1"

func newHub(verifier *tokenVerifier, projectID string, ctx context.Context) *Hub {
	if ctx == nil {
		ctx = context.Background()
	}
	return &Hub{
		rooms:     make(map[string]*Room),
		verifier:  verifier,
		projectID: projectID,
		ctx:       ctx,
		members:   make(map[string]*memberEntry),
	}
}

// isRideMember reports whether uid may receive this ride's positions.
//
// The read is made with the rider's OWN ID token, so the Firestore security
// rules are the source of truth: a rider who is not in groups/<ride>.member_ids
// simply cannot read the document. Any error denies (fail closed).
func (h *Hub) isRideMember(rideID, uid, token string) bool {
	if rideID == "" || uid == "" || h.projectID == "" {
		return false
	}
	h.membersMu.Lock()
	e := h.members[rideID]
	h.membersMu.Unlock()
	if e != nil && time.Now().Before(e.exp) {
		return e.ids[uid]
	}
	ids, err := fetchRideMembers(h.projectID, rideID, token)
	if err != nil {
		// A Firestore blip must not become an open door.
		log.Printf("ws auth: membership lookup failed for ride %q: %v", rideID, err)
		return false
	}
	h.membersMu.Lock()
	if len(h.members) >= membershipLimit {
		h.members = make(map[string]*memberEntry)
	}
	h.members[rideID] = &memberEntry{ids: ids, exp: time.Now().Add(membershipTTL)}
	h.membersMu.Unlock()
	return ids[uid]
}

// fetchRideMembers reads groups/<rideID>.member_ids over the Firestore REST API
// with the rider's token. The document shape is the one the app writes.
func fetchRideMembers(projectID, rideID, token string) (map[string]bool, error) {
	u := firestoreBaseURL + "/projects/" + url.PathEscape(projectID) +
		"/databases/(default)/documents/groups/" + url.PathEscape(rideID) +
		"?mask.fieldPaths=member_ids"
	req, err := http.NewRequest(http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	client := &http.Client{Timeout: 3 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("firestore status %d", resp.StatusCode)
	}
	var doc struct {
		Fields struct {
			MemberIds struct {
				ArrayValue struct {
					Values []struct {
						StringValue string `json:"stringValue"`
					} `json:"values"`
				} `json:"arrayValue"`
			} `json:"member_ids"`
		} `json:"fields"`
	}
	if err := json.Unmarshal(body, &doc); err != nil {
		return nil, err
	}
	ids := make(map[string]bool, len(doc.Fields.MemberIds.ArrayValue.Values))
	for _, v := range doc.Fields.MemberIds.ArrayValue.Values {
		if v.StringValue != "" {
			ids[v.StringValue] = true
		}
	}
	return ids, nil
}

// room returns the room for a ride, creating it if needed. Caller holds h.mu.
func (h *Hub) room(rideID string) *Room {
	r, ok := h.rooms[rideID]
	if !ok {
		r = newRoom(rideID)
		h.rooms[rideID] = r
		go r.run()
	}
	return r
}

// register adds a connection to its ride room.
func (h *Hub) register(c *Client) {
	h.mu.Lock()
	r := h.room(c.roomID)
	r.users.Add(1)
	h.mu.Unlock()
	r.events <- roomEvent{register: c}
}

// unregister removes a connection; the room is dropped once it is empty.
func (h *Hub) unregister(c *Client) {
	h.mu.Lock()
	r, ok := h.rooms[c.roomID]
	if !ok {
		h.mu.Unlock()
		return
	}
	h.mu.Unlock()

	r.events <- roomEvent{unregister: c}

	h.mu.Lock()
	if r.users.Add(-1) == 0 {
		if cur, ok := h.rooms[c.roomID]; ok && cur == r {
			delete(h.rooms, c.roomID)
			close(r.done) // wake the room goroutine
		}
	}
	h.mu.Unlock()
}

// postPing routes a location ping into the room event loop (dropped if the queue is full).
func (h *Hub) postPing(p *LocationPing) {
	h.mu.Lock()
	r, ok := h.rooms[p.RideID]
	h.mu.Unlock()
	if !ok {
		return
	}
	select {
	case r.events <- roomEvent{ping: p}:
	default:
	}
}

// stopAll closes every room and its clients (graceful shutdown).
func (h *Hub) stopAll() {
	h.mu.Lock()
	rooms := make([]*Room, 0, len(h.rooms))
	for _, r := range h.rooms {
		rooms = append(rooms, r)
	}
	h.rooms = make(map[string]*Room)
	h.mu.Unlock()
	for _, r := range rooms {
		close(r.done)
	}
}

// ---------------------------------------------------------------------------
// HTTP layer
// ---------------------------------------------------------------------------

var upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	// Real deployments must restrict this to the app/web origins.
	// shortcut: allow all origins, swap for a per-env allowlist before production.
	CheckOrigin: func(r *http.Request) bool { return true },
}

func main() {
	addr := flag.String("addr", envOr("ADDR", ":8080"), "listen address")
	flag.Parse()

	// The project id binds the tokens to THIS Firebase project: a token minted
	// for another project (or a random JWT) is rejected.
	projectID := envOr("FIREBASE_PROJECT_ID", envOr("GCLOUD_PROJECT", ""))
	if projectID == "" {
		log.Fatal("FIREBASE_PROJECT_ID is required: the gateway verifies Firebase ID tokens against it")
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	verifier, err := newTokenVerifier(ctx, projectID, firebaseJWKSURL)
	if err != nil {
		log.Fatalf("token verifier: %v", err)
	}

	hub := newHub(verifier, projectID, ctx)
	mux := http.NewServeMux()
	// The auth middleware runs BEFORE the upgrade: an unauthenticated request
	// never becomes a WebSocket.
	mux.HandleFunc("/ws", hub.requireAuth(hub.handleWS))
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		hub.mu.Lock()
		rooms := len(hub.rooms)
		users := 0
		for _, r := range hub.rooms {
			users += int(r.users.Load())
		}
		hub.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]int{"rooms": rooms, "clients": users})
	})

	srv := &http.Server{Addr: *addr, Handler: mux}
	go func() {
		log.Printf("weride gateway listening on %s (project %s)", *addr, projectID)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("server error: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop
	log.Println("shutting down")
	hub.stopAll()
	_ = srv.Close()
}

// handleWS upgrades the connection and starts the client pumps.
//
// It runs behind requireAuth: the rider's identity comes from the verified
// token in the request context, never from the query string.
func (h *Hub) handleWS(w http.ResponseWriter, r *http.Request) {
	rideID := strings.TrimSpace(r.URL.Query().Get("ride_id"))
	user, ok := userFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	// Auth proves WHO you are; this proves you may see this ride. Both are
	// required before the socket exists.
	rawToken, _ := tokenFromContext(r.Context())
	if !h.isRideMember(rideID, user.UID, rawToken) {
		log.Printf("ws auth rejected: %q is not a member of ride %q", user.UID, rideID)
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("upgrade failed: %v", err)
		return
	}
	// The authenticated subject is the rider's id — not the claimed one.
	c := newClient(conn, h, rideID, user, h.ctx)
	h.register(c)
	go c.writePump()
	go c.readPump()
}

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
