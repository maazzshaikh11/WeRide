/**
 * Scenario sanity guard (item 1): the ground truth is the yardstick for every
 * gate, so it gets its own test. Catches the class of bug that poisoned S3 —
 * a "parked" rider moving backwards — before it can inflate an error metric.
 */
import { SINGLE } from '../src/screens/map/sim/scenarios';
import { meters } from '../src/screens/map/sim/harness';

const DT_MS = 100;

describe('scenario truth sanity', () => {
  it('every scenario: speed >= 0, |accel| <= 6, no teleport, displacement = integral of speed, no unscripted heading jumps', () => {
    const rows: string[] = [];
    for (const sc of SINGLE) {
      let pathM = 0;
      let integralM = 0;
      let maxAccel = 0;
      let maxStepOver = 0;
      let negativeSpeed = 0;
      let headingJumps = 0;
      const dt = DT_MS / 1000;
      let prev = sc.motion(0);
      for (let t = DT_MS; t <= sc.durationMs; t += DT_MS) {
        const cur = sc.motion(t);
        const step = meters(prev, cur);
        const dSpeed = cur.speed - prev.speed;
        maxAccel = Math.max(maxAccel, Math.abs(dSpeed) / dt);
        if (cur.speed < 0) negativeSpeed += 1;
        const allowed = Math.max(cur.speed, prev.speed) * dt * 1.5 + 0.5;
        maxStepOver = Math.max(maxStepOver, step - allowed);
        pathM += step;
        integralM += ((cur.speed + prev.speed) / 2) * dt;
        let dHeading = Math.abs(cur.heading - prev.heading);
        if (dHeading > 180) dHeading = 360 - dHeading;
        if (dHeading / dt > 90) headingJumps += 1;
        prev = cur;
      }
      const drift = pathM > 1 ? Math.abs(pathM - integralM) / pathM : 0;
      rows.push(
        `${sc.name}: path=${pathM.toFixed(1)}m integral=${integralM.toFixed(1)}m drift=${(drift * 100).toFixed(2)}% ` +
          `maxAccel=${maxAccel.toFixed(1)} neg=${negativeSpeed} teleportOver=${maxStepOver.toFixed(2)}m headingJumps=${headingJumps}`,
      );
      expect(negativeSpeed).toBe(0);
      expect(maxAccel).toBeLessThanOrEqual(6.001);
      expect(maxStepOver).toBeLessThanOrEqual(0.01);
      expect(drift).toBeLessThanOrEqual(0.01);
      // Only the scripted 90-degree turns may jump; a straight scenario must not.
      if (!sc.name.startsWith('S2')) expect(headingJumps).toBe(0);
    }
    // eslint-disable-next-line no-console -- the table is the artifact
    console.log('\nscenario sanity\n' + rows.join('\n'));
  });
});
