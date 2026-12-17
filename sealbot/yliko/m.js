/* Sealbot material pages: which personal link (?apo=…) opened the page, and how far the main video was watched.
   No cookies, no local storage: the code lives only in this page's memory. Events go to the Sealbot server. */
(function () {
  var apo = (new URLSearchParams(location.search).get('apo') || '').toLowerCase().slice(0, 40);
  var page = location.pathname.replace(/index\.html$/, '');
  var sent = {};
  function send(ev, once) {
    if (once && sent[ev]) return; sent[ev] = 1;
    var b = JSON.stringify({ page: page, apo: apo, ev: ev });
    try { if (navigator.sendBeacon && navigator.sendBeacon('https://admin.sphragisai.com/m', b)) return; } catch (e) {}
    try { fetch('https://admin.sphragisai.com/m', { method: 'POST', body: b, keepalive: true, mode: 'no-cors' }); } catch (e) {}
  }
  send('open', true);
  var v = document.querySelector('video');
  if (v) {
    v.addEventListener('play', function () { send('play', true); });
    v.addEventListener('timeupdate', function () {
      if (!v.duration) return;
      var p = v.currentTime / v.duration;
      if (p >= 0.25) send('p25', true);
      if (p >= 0.5) send('p50', true);
      if (p >= 0.97) send('p100', true);
    });
    v.addEventListener('ended', function () { send('p100', true); });
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    var h = a.getAttribute('href');
    if (/\.pdf$/i.test(h)) send('pdf', false);
    else if (v && a.hasAttribute('download') && /\.mp4$/i.test(h) && v.querySelector('source') && h === v.querySelector('source').getAttribute('src')) send('video_dl', false);
  });
})();
