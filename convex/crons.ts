import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// 04:00 UTC daily: re-scrape watched source pages and reissue chained
// receipts when the page text changed.
crons.daily(
  "recheck watched sources",
  { hourUTC: 4, minuteUTC: 0 },
  internal.sourceWatch.checkAll,
  {}
);

// Hourly: delete audio files that were uploaded but never transcribed.
crons.hourly(
  "cleanup transcribed audio",
  { minuteUTC: 17 },
  internal.runs.cleanupAudio,
  {}
);

// Daily: retention cleanup for runs, unshared receipts and snapshots, orphan
// snapshots, watches, and sources (rules in src/lib/privacy.js).
crons.daily(
  "retention cleanup",
  { hourUTC: 3, minuteUTC: 20 },
  internal.retention.cleanup,
  {}
);

export default crons;
