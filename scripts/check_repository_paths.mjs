import { execFileSync } from 'node:child_process';

// Check Git's paths, since Windows resolves incorrectly cased folders locally.
const paths = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const invalid = paths.filter((path) => /^(frontend|backend)\//i.test(path) && !/^(Frontend|Backend)\//.test(path));
const seen = new Map();
for (const path of paths) {
  const key = path.toLowerCase();
  if (seen.has(key)) invalid.push(`${path} duplicates ${seen.get(key)}`);
  seen.set(key, path);
}
if (invalid.length) {
  console.error('Use canonical Frontend/ and Backend/ paths with no case collisions:\n' + invalid.join('\n'));
  process.exitCode = 1;
} else {
  console.log('Repository path casing is valid.');
}
