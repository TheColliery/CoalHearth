// The user's home folder, asked in one place (CJS, builtins only). An empty or relative value is
// treated as no home folder.
'use strict';

const os = require('node:os');
const path = require('node:path');
const { physical } = require('./project-root.js');

// `given`, or the account's home when nothing is given, as an absolute path; null when there is none. Never throws
// (on Windows os.homedir() throws for an empty or very short USERPROFILE).
function userHome(given) {
  let home;
  try { home = given === undefined ? os.homedir() : given; } catch { return null; }
  return typeof home === 'string' && path.isAbsolute(home) ? home : null;
}

// The home a project walk stops at. With no home it is the top folder of the disk, which the walk counts as no home:
// every folder is then outside home, where only a .git marks a project.
function walkHome(home, startDir) {
  return userHome(home) || path.parse(physical(startDir)).root;
}

module.exports = { userHome, walkHome };
