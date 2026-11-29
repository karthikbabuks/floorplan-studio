/**
 * project-upgrade.js — the one place a saved project is brought up to date.
 *
 * A project reaches the app by two roads: read from `project.json` on disk, or
 * pulled back out of a dashboard Home Assistant already has (the design
 * embedded in its ownership stamp, `ha-write.js` `loadProject`). The second
 * road can hand back a design written by ANY earlier version — a dashboard
 * deployed a year ago and never regenerated still carries the project as it
 * was then. Both roads go through this function, so a migration written once
 * covers a project on disk and a dashboard reopened from Home Assistant alike,
 * and the reopened one is shown upgraded at once rather than after a reload.
 *
 * The rule this file enforces by existing: an older project is UPGRADED, never
 * refused. The project format only ever grows — new fields are optional and a
 * project without them draws as it always did — so today there is nothing to
 * migrate and this returns its argument untouched. When a change does need old
 * data rewritten, the step goes here, keyed on what the data looks like rather
 * than on a version number (an embedded project carries no reliable one), and
 * it must leave an already-current project exactly as it found it.
 *
 * `test/fixtures/` holds dashboards frozen as earlier versions deployed them;
 * the suite reopens each one through this function and requires that it loads,
 * draws and regenerates. A fixture there is never rewritten to suit new code.
 *
 * Pure: no files, no data directory, no Home Assistant.
 */
'use strict';

function upgradeProject(project) {
  if (!project || typeof project !== 'object' || Array.isArray(project)) return project;
  /* No migrations yet: every project any version has written is current. */
  return project;
}

module.exports = { upgradeProject };
