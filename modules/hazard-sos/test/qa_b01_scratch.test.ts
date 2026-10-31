/** QA scratch test (B-01): 5+ reports within <50m must form exactly ONE cluster.
 *  Added by QA agent for missing evidence coverage. Delete after review. */
import { dbscan } from '../src/dbscan/dbscan';

describe('QA B-01 scratch: DBSCAN 5+ reports within 50m', () => {
  it('dbscan_5_reports_within_50m_form_one_cluster', () => {
    const base = 1700000000000;
    // ~11m per 0.0001 deg lat; all pairs well under 50m from (37.7749, -122.4194)
    const lats = [37.7749, 37.7750, 37.7751, 37.7752, 37.7753];
    const reports = lats.map((lat, i) => ({
      report_id: `r${i + 1}`,
      rider_id: `rider_${i + 1}`,
      group_id: 'group_1',
      hazard_type: 'pothole',
      lat,
      lng: -122.4194,
      timestamp_hlc: `${base}-${i + 1}`,
      reported_at_hlc: `${base}-${i + 1}`,
    }));
    const clusters = dbscan(reports, 50, 2);
    // eslint-disable-next-line no-console
    console.info(`[qa-b01] reports=${reports.length} clusters=${clusters.length} sizes=[${clusters.map((c) => c.reports.length).join(',')}]`);
    expect(clusters.length).toBe(1);
    expect(clusters[0].reports.length).toBe(5);
  });
});
