package main

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/MicahParks/jwkset"
	"github.com/golang-jwt/jwt/v5"
	"github.com/gorilla/websocket"
)

const testProjectID = "weride-test"

// ---------------------------------------------------------------------------
// Auth test harness: a local JWKS server + tokens signed with its key
// ---------------------------------------------------------------------------

type authHarness struct {
	srv     *httptest.Server
	key     *rsa.PrivateKey
	keyID   string
	project string
}

func newAuthHarness(t *testing.T) *authHarness {
	t.Helper()

	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("rsa key: %v", err)
	}
	const keyID = "test-key-1"
	jwk, err := jwkset.NewJWKFromKey(&key.PublicKey, jwkset.JWKOptions{
		Metadata: jwkset.JWKMetadataOptions{
			KID: keyID,
			USE: jwkset.UseSig,
			ALG: jwkset.AlgRS256,
		},
	})
	if err != nil {
		t.Fatalf("jwk: %v", err)
	}
	store := jwkset.NewMemoryStorage()
	if err := store.KeyWrite(context.Background(), jwk); err != nil {
		t.Fatalf("jwk write: %v", err)
	}
	raw, err := store.JSON(context.Background())
	if err != nil {
		t.Fatalf("jwk json: %v", err)
	}
	jwksServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(raw)
	}))
	t.Cleanup(jwksServer.Close)

	return &authHarness{srv: jwksServer, key: key, keyID: keyID, project: testProjectID}
}

// token mints a Firebase-like ID token for the given subject.
func (a *authHarness) token(t *testing.T, subject string, mutate ...func(jwt.MapClaims)) string {
	t.Helper()
	now := time.Now()
	claims := jwt.MapClaims{
		"sub":            subject,
		"aud":            a.project,
		"iss":            firebaseIssuerPrefix + a.project,
		"iat":            now.Unix(),
		"exp":            now.Add(time.Hour).Unix(),
		"auth_time":      now.Unix(),
		"email":          subject + "@example.test",
		"email_verified": true,
	}
	for _, m := range mutate {
		m(claims)
	}
	tok := jwt.NewWithClaims(jwt.SigningMethodRS256, claims)
	tok.Header["kid"] = a.keyID
	signed, err := tok.SignedString(a.key)
	if err != nil {
		t.Fatalf("sign: %v", err)
	}
	return signed
}

// newTestServer starts the gateway behind the auth middleware.
func newTestServer(t *testing.T, harness *authHarness) *httptest.Server {
	t.Helper()
	verifier, err := newTokenVerifier(context.Background(), harness.project, harness.srv.URL)
	if err != nil {
		t.Fatalf("verifier: %v", err)
	}
	// Firestore stub: everyone is in every ride except "members-only".
	fs := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ride := r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]
		members := []string{"u1", "u2", "u3", "u4"}
		if ride == "members-only" {
			members = []string{"u1"}
		}
		values := make([]string, 0, len(members))
		for _, m := range members {
			values = append(values, `{"stringValue":"`+m+`"}`)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"fields":{"member_ids":{"arrayValue":{"values":[` +
			strings.Join(values, ",") + `]}}}}`))
	}))
	t.Cleanup(fs.Close)
	prevFS := firestoreBaseURL
	firestoreBaseURL = fs.URL
	t.Cleanup(func() { firestoreBaseURL = prevFS })

	h := newHub(verifier, harness.project, context.Background())
	mux := http.NewServeMux()
	mux.HandleFunc("/ws", h.requireAuth(h.handleWS))
	srv := httptest.NewServer(mux)
	t.Cleanup(func() {
		srv.Close()
		h.stopAll()
	})
	return srv
}

func dial(t *testing.T, srv *httptest.Server, rideID, userID, token string) *websocket.Conn {
	t.Helper()
	u := "ws" + strings.TrimPrefix(srv.URL, "http") + "/ws?ride_id=" + rideID + "&user_id=" + userID
	if token != "" {
		u += "&token=" + token
	}
	c, _, err := websocket.DefaultDialer.Dial(u, nil)
	if err != nil {
		t.Fatalf("dial %s: %v", userID, err)
	}
	t.Cleanup(func() { _ = c.Close() })
	return c
}

// dialExpectStatus dials without a successful upgrade and returns the HTTP status.
func dialExpectStatus(t *testing.T, srv *httptest.Server, rideID, userID, token string) int {
	t.Helper()
	u := "ws" + strings.TrimPrefix(srv.URL, "http") + "/ws?ride_id=" + rideID + "&user_id=" + userID
	if token != "" {
		u += "&token=" + token
	}
	_, resp, err := websocket.DefaultDialer.Dial(u, nil)
	if err == nil {
		t.Fatalf("expected the upgrade to be rejected")
	}
	if resp == nil {
		t.Fatalf("expected an HTTP response, got %v", err)
	}
	defer resp.Body.Close()
	return resp.StatusCode
}

func sendPing(t *testing.T, c *websocket.Conn, rideID, userID string, lat, lon, bearing float64) {
	t.Helper()
	b, _ := json.Marshal(LocationPing{RideID: rideID, UserID: userID, Latitude: lat, Longitude: lon, Bearing: bearing})
	if err := c.WriteMessage(websocket.TextMessage, b); err != nil {
		t.Fatalf("write: %v", err)
	}
}

func readUpdate(t *testing.T, c *websocket.Conn) GroupLocationUpdate {
	t.Helper()
	_ = c.SetReadDeadline(time.Now().Add(3 * time.Second))
	_, data, err := c.ReadMessage()
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	var u GroupLocationUpdate
	if err := json.Unmarshal(data, &u); err != nil {
		t.Fatalf("decode: %v", err)
	}
	return u
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

func TestValidTokenIsAccepted(t *testing.T) {
	harness := newAuthHarness(t)
	srv := newTestServer(t, harness)
	c := dial(t, srv, "ride-1", "u1", harness.token(t, "u1"))
	if c == nil {
		t.Fatal("expected an open connection")
	}
}

func TestMissingTokenIsRejected(t *testing.T) {
	harness := newAuthHarness(t)
	srv := newTestServer(t, harness)
	if got := dialExpectStatus(t, srv, "ride-1", "u1", ""); got != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", got)
	}
}

func TestMalformedTokenIsRejected(t *testing.T) {
	harness := newAuthHarness(t)
	srv := newTestServer(t, harness)
	if got := dialExpectStatus(t, srv, "ride-1", "u1", "not-a-jwt"); got != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", got)
	}
}

func TestExpiredTokenIsRejected(t *testing.T) {
	harness := newAuthHarness(t)
	srv := newTestServer(t, harness)
	expired := harness.token(t, "u1", func(c jwt.MapClaims) {
		c["exp"] = time.Now().Add(-time.Minute).Unix()
		c["iat"] = time.Now().Add(-2 * time.Hour).Unix()
	})
	if got := dialExpectStatus(t, srv, "ride-1", "u1", expired); got != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", got)
	}
}

func TestTokenFromAnotherProjectIsRejected(t *testing.T) {
	harness := newAuthHarness(t)
	srv := newTestServer(t, harness)
	other := harness.token(t, "u1", func(c jwt.MapClaims) {
		c["aud"] = "some-other-project"
		c["iss"] = firebaseIssuerPrefix + "some-other-project"
	})
	if got := dialExpectStatus(t, srv, "ride-1", "u1", other); got != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", got)
	}
}

func TestSubjectMustMatchUserID(t *testing.T) {
	harness := newAuthHarness(t)
	srv := newTestServer(t, harness)
	// A valid token for rider B, claimed as rider A.
	token := harness.token(t, "u2")
	if got := dialExpectStatus(t, srv, "ride-1", "u1", token); got != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", got)
	}
}

// A valid token is not enough: the rider must be in the ride's member list.
func TestNonMemberCannotSubscribeToARide(t *testing.T) {
	harness := newAuthHarness(t)
	srv := newTestServer(t, harness)

	if code := dialExpectStatus(t, srv, "members-only", "u2", harness.token(t, "u2")); code != http.StatusForbidden {
		t.Fatalf("expected 403 for a non-member, got %d", code)
	}
	// The member of the same ride still connects.
	c := dial(t, srv, "members-only", "u1", harness.token(t, "u1"))
	sendPing(t, c, "members-only", "u1", 1, 2, 0)
}

func TestMissingRideOrUserIsBadRequest(t *testing.T) {
	harness := newAuthHarness(t)
	srv := newTestServer(t, harness)
	if got := dialExpectStatus(t, srv, "", "u1", harness.token(t, "u1")); got != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", got)
	}
	if got := dialExpectStatus(t, srv, "ride-1", "", harness.token(t, "u1")); got != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", got)
	}
}

func TestVerifiedUserIsInTheRequestContext(t *testing.T) {
	harness := newAuthHarness(t)
	verifier, err := newTokenVerifier(context.Background(), harness.project, harness.srv.URL)
	if err != nil {
		t.Fatalf("verifier: %v", err)
	}
	user, err := verifier.Verify(context.Background(), harness.token(t, "u1"))
	if err != nil {
		t.Fatalf("verify: %v", err)
	}
	if user.UID != "u1" || user.Email != "u1@example.test" {
		t.Fatalf("unexpected claims: %+v", user)
	}
	// The context binding used by the middleware.
	ctx := context.WithValue(context.Background(), authContextKey{}, user)
	got, ok := userFromContext(ctx)
	if !ok || got.UID != "u1" {
		t.Fatalf("context lookup failed: %+v %v", got, ok)
	}
}

// ---------------------------------------------------------------------------
// Gateway behaviour
// ---------------------------------------------------------------------------

func TestGroupBroadcastReachesPeers(t *testing.T) {
	harness := newAuthHarness(t)
	srv := newTestServer(t, harness)
	a := dial(t, srv, "ride-1", "u1", harness.token(t, "u1"))
	b := dial(t, srv, "ride-1", "u2", harness.token(t, "u2"))

	sendPing(t, a, "ride-1", "u1", 12.9716, 77.5946, 90)

	got := readUpdate(t, b)
	if got.RideID != "ride-1" || len(got.Riders) != 1 {
		t.Fatalf("unexpected update: %+v", got)
	}
	r := got.Riders[0]
	if r.UserID != "u1" || r.Latitude != 12.9716 || r.Longitude != 77.5946 || r.Bearing != 90 {
		t.Fatalf("unexpected rider state: %+v", r)
	}
}

func TestPingIsThrottledToOnePerSecond(t *testing.T) {
	harness := newAuthHarness(t)
	srv := newTestServer(t, harness)
	a := dial(t, srv, "ride-2", "u1", harness.token(t, "u1"))
	b := dial(t, srv, "ride-2", "u2", harness.token(t, "u2"))

	// Three pings inside the same throttle window: only the first is accepted.
	sendPing(t, a, "ride-2", "u1", 1, 1, 0)
	sendPing(t, a, "ride-2", "u1", 2, 2, 0)
	sendPing(t, a, "ride-2", "u1", 3, 3, 0)

	first := readUpdate(t, b)
	if len(first.Riders) != 1 || first.Riders[0].Latitude != 1 {
		t.Fatalf("expected only the first ping to be accepted, got %+v", first.Riders)
	}

	_ = b.SetReadDeadline(time.Now().Add(1500 * time.Millisecond))
	if _, _, err := b.ReadMessage(); err == nil {
		t.Fatal("expected no further broadcast while the user is throttled")
	}
}

func TestClientPayloadLayoutDecodes(t *testing.T) {
	// The exact frame the React Native client sends (app/src/hooks/useGroupRideSocket.ts).
	const raw = `{"ride_id":"r1","user_id":"u1","lat":12.97,"lng":77.59,"bearing":90}`
	var p LocationPing
	if err := json.Unmarshal([]byte(raw), &p); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if p.RideID != "r1" || p.UserID != "u1" || p.Latitude != 12.97 || p.Longitude != 77.59 || p.Bearing != 90 {
		t.Fatalf("unexpected decode: %+v", p)
	}
}

func TestPingerDoesNotReceiveItsOwnUpdate(t *testing.T) {
	harness := newAuthHarness(t)
	srv := newTestServer(t, harness)
	a := dial(t, srv, "ride-3", "u1", harness.token(t, "u1"))

	sendPing(t, a, "ride-3", "u1", 5, 5, 0)
	_ = a.SetReadDeadline(time.Now().Add(1500 * time.Millisecond))
	if _, _, err := a.ReadMessage(); err == nil {
		t.Fatal("sender should not receive its own group update")
	}
}
