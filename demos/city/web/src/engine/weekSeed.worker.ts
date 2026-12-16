import { buildDayEventSeedSql } from './citySeeder';

// Seed generation runs the traffic and pedestrian simulations. Keep it off
// the render thread and send at most one day ahead of the PGlite writer.
self.onmessage = ({ data }: MessageEvent<number>) => {
  self.postMessage(buildDayEventSeedSql(data));
};
