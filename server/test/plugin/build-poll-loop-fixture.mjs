// Emit an isolated Luau test script for the plugin's poll loop: request headers,
// command execution, the command/control loops, and start/stop.
// From the repo root: node server/test/plugin/build-poll-loop-fixture.mjs > poll-loop-test.luau
// Run the emitted source with the Studio MCP run_luau tool in Edit mode on a scratch
// place. Require POLL_LOOP_SUMMARY 15 0. It fakes HttpService and never reaches a broker.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const plugin = readFileSync(new URL('../../../plugin/GaxiaRbxTools.lua', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const fixture = readFileSync(new URL('./poll-loop.fixture.luau', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
function block(start, end) {
  const i = plugin.indexOf(start);
  const j = plugin.indexOf(end, i);
  assert(i >= 0 && j > i, `Plugin poll-loop extraction boundary changed: ${start}`);
  return plugin.slice(i, j);
}
const source = [
  block('type Server = {', 'do\n    local okUrl, savedUrl = pcall'),
  block('local function setLinkState(', "-- Recent commands for the panel's activity list"),
  block('local function requestHeaders(', '-- ---------------------------------------------------------------------------\n-- Play-mode server context'),
  block('local HANDLER_TIMEOUT_S', '-- ---------------------------------------------------------------------------\n-- Gaxia RBX Tools island'),
  block('local function startPolling()', '\nif hasPanel then\n    statusButton.Click:Connect'),
].join('\n');
assert.equal(fixture.split('SOURCE_BLOCK').length, 2, 'Fixture must contain one insertion point');
process.stdout.write(fixture.replace('SOURCE_BLOCK', () => source));
