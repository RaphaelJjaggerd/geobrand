// Sticker map: the colours of the playable map and the home globe.
(function () {
  const map = {
    globe: '#5f8aff', rim: '#111', rimW: 3, sea: '#3d6bff',   // sea: the page blue, so the flat map melts into it
    land: '#c8f560', border: '#111', borderW: 1.8, region: 'rgba(17,17,17,.42)', regionW: 0.8,
    guessFill: '#ffffff', guessStroke: '#111',
    answerFill: '#ffd43b', answerStroke: '#111', markW: 2.5,
    line: '#111', lineW: 3, lineDash: [1, 8],
  };
  window.SKIN = {
    map,
    // the home globe is the same map, slowly turning. Drag or flick it.
    home(el) { const m = MI.createMap(el, { style: map, mode: 'globe', zoom: false, fill: 0.47, tilt: 18 }); m.spin(true); return m; },
  };
})();
