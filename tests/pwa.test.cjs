const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const read = file => fs.readFileSync(path.join(root,file));
const worker = {self:{}};
vm.runInNewContext(read('precache-manifest.js').toString(),worker);
const release = worker.self.ARCANUM_PRECACHE;
test('release metadata, manifest scope and PNG icon dimensions are consistent', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(release.version,pkg.version);
  assert.equal(lock.version,pkg.version);
  assert.equal(lock.packages[''].version,pkg.version);
  assert.match(read('arcanum_tarot_browsergame_codex.html').toString(),new RegExp('content="'+pkg.version.replace(/\./g,'\\.')+'"'));
  assert.ok(read('CHANGELOG.md').toString().includes('## '+pkg.version));
  assert.equal(manifest.scope,'./');
  assert.equal(manifest.start_url,'./arcanum_tarot_browsergame_codex.html');
  assert.equal(manifest.display,'standalone');
  for(const [file,size] of [['icons/icon-192.png',192],['icons/icon-512.png',512],['icons/apple-touch-icon.png',180]]) {
    const png=read(file);
    assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);
    assert.equal(png.readUInt32BE(16),size); assert.equal(png.readUInt32BE(20),size);
  }
  assert.ok(manifest.icons.some(i=>i.sizes==='512x512' && i.purpose.includes('maskable')));
});
test('all offline resources are byte-pinned, with no dynamic or external cache entry', () => {
  const assets = Array.from(release.assets);
  assert.equal(new Set(assets.map(a=>a.path)).size,assets.length);
  assert.ok(assets.length>=29);
  for(const asset of assets) {
    assert.match(asset.path,/^(arcanum_tarot_browsergame_codex\.html|manifest\.webmanifest|(?:js|css|icons|vendor)\/[a-zA-Z0-9._/-]+)$/);
    assert.ok(!asset.path.includes('..'));
    const bytes=read(asset.path);
    assert.equal(asset.sha,crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),asset.path);
  }
  const html=read('arcanum_tarot_browsergame_codex.html').toString();
  for(const m of html.matchAll(/(?:src|href)="((?:js|css|icons|vendor)\/[^"]+)"/g))
    assert.ok(assets.some(a=>a.path===m[1]),m[1]);
  assert.ok(assets.some(a=>a.path==='manifest.webmanifest'));
  assert.equal(release.id,crypto.createHash('sha1').update(JSON.stringify(assets)).digest('hex'));
});
