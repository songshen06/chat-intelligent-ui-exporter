// Runs only in sandbox.html: an opaque origin with no access to ChatGPT pages,
// cookies or extension APIs, where executing the compiled UI code is allowed.
(function(root) {
  'use strict';
  const execute = (code, scope) => Function(...Object.keys(scope), code)(...Object.values(scope));
  function handle(request) {
    try {return {tree:root.ChatExportDilRender.evaluate(request.dil, execute)};}
    catch (e) {return {error:String(e?.message || e)};}
  }
  async function evaluateIsolated(dil) {
    const source = root.ChatExportDilRender.source() + `\nself.onmessage = event => {try {const execute = (code, scope) => Function(...Object.keys(scope), code)(...Object.values(scope));const tree = ChatExportDilRender.evaluate(event.data, execute);let variants = [];try {variants = ChatExportDilRender.stateVariants(event.data, execute);} catch {}self.postMessage({tree, variants});} catch (e) {self.postMessage({error:String(e?.message || e)});}};`;
    const url = URL.createObjectURL(new Blob([source], {type:'text/javascript'}));
    let worker;
    try {
      worker = new Worker(url);
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {worker.terminate();reject(Error('Course evaluation timed out'));}, 5000);
        worker.onmessage = e => {clearTimeout(timer);e.data?.error ? reject(Error(e.data.error)) : resolve(e.data);};
        worker.onerror = e => {clearTimeout(timer);reject(Error(e.message || 'Course evaluation failed'));};
        worker.postMessage(dil);
      });
    } finally {worker?.terminate();URL.revokeObjectURL(url);}
  }
  // Fonts are awaited once per sandbox, not once per card.
  const fontsReady = new WeakMap();
  const fonts = doc => {if (!fontsReady.has(doc)) fontsReady.set(doc, Promise.resolve(doc.fonts?.ready).then(noop, noop));return fontsReady.get(doc);};
  const noop = () => {};
  const ms = value => Math.round(value);
  async function warmup(doc = root.document) {
    const started = performance.now();
    try {
      await fonts(doc);
      // Characters of each script the languages use, so their fonts are loaded before the first card.
      await root.ChatExportDilRender.snapshotPng({type:'card', props:{}, children:[{type:'text', props:{}, children:['Aa 0 预熱 あ 한 Я']}]}, doc, {waitFonts:false});
      return {warmupMs:ms(performance.now() - started)};
    } catch (e) {return {error:String(e?.message || e)};}
  }
  // Each top-level card is drawn offscreen into a PNG, all cards in parallel;
  // prose stays as a tree.
  async function snapshot(request, doc = root.document) {
    try {
      const started = performance.now(), render = root.ChatExportDilRender, isolated = await evaluateIsolated(request.dil), tree = isolated.tree, evaluated = performance.now();
      await fonts(doc);
      const fontsDone = performance.now();
      const segments = await Promise.all(render.segments(tree).map(async segment => {
        if (segment.kind !== 'card') return segment;
        try {return {...segment, ...await render.snapshotPng(render.withImages(segment.tree, request.dil?.images), doc, {waitFonts:false})};}
        catch (e) {return {...segment, error:String(e?.message || e)};}
      }));
      const cards = segments.filter(s => s.kind === 'card');
      // Text shown only in other states; a failure here never costs the cards.
      const variants = cards.length ? isolated.variants : [];
      return {segments, variants, timings:{evaluateMs:ms(evaluated - started), fontsMs:ms(fontsDone - evaluated), cardsMs:ms(performance.now() - fontsDone), cards:cards.length, layoutMs:cards.reduce((t, s) => t + (s.layoutMs || 0), 0), rasterMs:cards.reduce((t, s) => t + (s.rasterMs || 0), 0), decodeMs:cards.reduce((t, s) => t + (s.decodeMs || 0), 0), drawMs:cards.reduce((t, s) => t + (s.drawMs || 0), 0), encodeMs:cards.reduce((t, s) => t + (s.encodeMs || 0), 0), totalMs:ms(performance.now() - started)}};
    } catch (e) {return {error:String(e?.message || e)};}
  }
  root.ChatExportDilSandbox = {handle, snapshot, warmup, execute, evaluateIsolated};
  root.addEventListener?.('message', async event => {
    const port = event.ports?.[0];
    if (!port) return;
    // The text the cards and their notes get is in the language the sidebar is in.
    if (event.data?.locale) root.ChatExportI18n?.setLocale(event.data.locale);
    if (event.data?.type === 'dil:evaluate') {try {port.postMessage({tree:(await evaluateIsolated(event.data.dil)).tree});} catch (e) {port.postMessage({error:String(e?.message || e)});}}
    else if (event.data?.type === 'dil:warmup') port.postMessage(await warmup());
    else if (event.data?.type === 'appblock:preview') {
      try {const result = await root.ChatExportDilRender.appBlockPreview(event.data.block, root.document);port.postMessage(result, [result.png]);}
      catch (e) {port.postMessage({error:String(e?.message || e)});}
    }
    else if (event.data?.type === 'dil:snapshot') {
      const result = await snapshot(event.data);
      port.postMessage(result, (result.segments || []).map(s => s.png).filter(Boolean));
    }
  });
})(globalThis);
