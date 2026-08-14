import { setCrawlRunStatus } from '../src/db/queries/crawlRun.js';
await setCrawlRunStatus(4, 'aborted');
console.log('crawl_run #4 marked aborted');
process.exit(0);
