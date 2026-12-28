'use strict';

/* Called by surgical.js in its isolated data directory. No sockets, tokens or
 * real states. The transport records every requested write, including creates
 * that would leave an empty sidebar entry on a rejected install. */
module.exports = async function (t) {
  const assert = require('node:assert/strict');
  const fs = require('node:fs');
  const store = require('../floorplan_studio/app/lib/store');
  const ha = require('../floorplan_studio/app/lib/ha');
  const writer = require('../floorplan_studio/app/lib/ha-write');
  const mcp = require('../floorplan_studio/app/lib/mcp');
  const project = store.emptyProject();
  project.floors.push({
    id: 'g', name: 'Ground', extent: { w: 20, h: 20 }, rooms: [], openings: [], boundaries: [],
    items: ['light.agent_one', 'light.agent_two'].map((entity, i) => ({
      id: 'f' + (i + 1), kind: 'fixture', type: 'spot', at: [2 + i, 3], props: {}, entity,
    })),
  });
  await store.writeProject(project);
  const call = (name, args) => mcp.TOOLS.find(tool => tool.name === name).run(args);
  const options = { urlPath: 'test-plan', title: 'Test', includeHouse: false, embedProject: false };
  const preview = () => call('preview_dashboard', { ...options, checkTarget: true });
  const install = (id, extra = {}) => call('install_dashboard', { ...options, previewId: id, ...extra });
  const writes = [];
  let exists = false, config = null, corrupt = false;
  const session = {
    close() {},
    async send(msg) {
      switch (msg.type) {
        case 'lovelace/dashboards/list':
          return exists ? [{ url_path: 'test-plan' }, { url_path: 'unrelated-private-name' }] : [];
        case 'lovelace/config':
          assert.equal(msg.url_path, options.urlPath);
          return structuredClone(config);
        case 'lovelace/resources': return [];
        case 'lovelace/dashboards/create':
          writes.push('create');
          exists = true;
          return { url_path: msg.url_path };
        case 'lovelace/resources/create':
          writes.push('resource');
          return { id: 1 };
        case 'lovelace/config/save':
          writes.push('save');
          config = JSON.parse(JSON.stringify(msg.config));
          if (corrupt) config.views[0].path = 'different-view';
          return null;
        default: throw new Error('Unexpected message ' + msg.type);
      }
    },
  };
  const original = { ...ha }, connect = writer.connect, readThemes = writer.readThemes;
  try {
    writer.connect = async () => session;
    writer.readThemes = async () => null;
    ha.isConfigured = () => false;
    ha.stateMap = async () => { throw new Error('private connection details'); };
    ha.people = async () => [];
    await t('a failed or offline entity lookup never reports checked bindings', async () => {
      const offline = await preview();
      assert.equal(offline.entities.status, 'offline');
      assert.equal(offline.target.action, 'offline');
      ha.isConfigured = () => true;
      const failed = await preview();
      assert.equal(failed.entities.status, 'unchecked');
      assert.ok(!JSON.stringify(failed).includes('private connection details'));
    });

    ha.isConfigured = () => true;
    ha.stateMap = async () => ({ 'light.agent_one': { state: 'unavailable' } });
    await t('MCP preview locates broken bindings and refuses stale creates before any writes', async () => {
      const plan = await preview();
      assert.equal(plan.target.action, 'create');
      assert.equal(plan.entities.status, 'checked');
      assert.ok(plan.entities.issues.some(issue => issue.reasons.includes('floor:g:item:f1')));
      assert.ok(plan.entities.unavailable.includes('light.agent_one'));
      assert.ok(plan.entities.missing.includes('light.agent_two'));
      assert.ok(plan.previewId);
      const denied = await mcp.dispatch({ jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name: 'install_dashboard', arguments: { ...options, previewId: plan.previewId } } }, { allowInstall: false });
      assert.ok(denied.result.isError);
      await assert.rejects(() => install(plan.previewId, { includeHouse: true }), /stale/);
      await assert.rejects(() => install(plan.previewId, { dryRun: true }), /preview_dashboard/);
      await store.editProject(project => { project.name = 'Updated'; });
      await assert.rejects(() => install(plan.previewId), /stale/);
      const latest = await preview();
      await store.editRegistry('library', doc => { doc.types['fixture.spot'].label = 'Revised spot'; });
      await assert.rejects(() => install(latest.previewId), /stale/);
      assert.deepEqual(writes, []);
    });

    await t('guarded install checks ownership, remote changes, backups and read-back content', async () => {
      const plan = await preview();
      exists = true;
      config = { views: [{ title: 'private other design' }] };
      const blocked = await preview();
      assert.equal(blocked.target.action, 'blocked');
      assert.equal(blocked.previewId, undefined);
      assert.doesNotMatch(JSON.stringify(blocked), /private other design|unrelated-private-name/);
      await assert.rejects(() => install(plan.previewId), /not owned/);
      assert.deepEqual(writes, []);
      exists = false;
      config = null;
      const installed = await install(plan.previewId);
      assert.equal(installed.verified, true);
      assert.equal(installed.previewChecked, true);
      assert.equal(config.views[0].cards[0].cards.length, plan.views[0].cards);
      assert.deepEqual(writes, ['create', 'resource', 'save']);
      writes.length = 0;

      const current = await preview();
      assert.equal(current.target.action, 'update');
      assert.equal(current.target.sameProject, true);
      assert.equal(current.target.editable, false);
      config.title = 'Hand edit';
      await assert.rejects(() => install(current.previewId), /stale/);
      exists = false;
      await assert.rejects(() => install(current.previewId), /stale/);
      assert.deepEqual(writes, []);

      exists = true;
      const updated = await install((await preview()).previewId);
      assert.equal(updated.backedUp, true);
      assert.deepEqual(writes, ['resource', 'save']);
      const dir = store.dataDir() + '/backups/';
      const backup = fs.readdirSync(dir).find(file => file.startsWith('dashboard-test-plan-'));
      assert.equal(JSON.parse(fs.readFileSync(dir + backup, 'utf8')).title, 'Hand edit');
      corrupt = true;
      const fresh = await preview();
      await assert.rejects(() => install(fresh.previewId), /read-back/);
    });
  } finally {
    Object.assign(ha, original);
    writer.connect = connect;
    writer.readThemes = readThemes;
  }
};
