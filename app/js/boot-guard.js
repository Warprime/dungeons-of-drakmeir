// Boot guard (a plain script, loaded before the game's modules). If the game hasn't shown its
// title screen after a few seconds, it shows what went wrong instead of a silent loading square:
// any script errors caught so far, including a game file that failed to load. It also catches
// errors in the module files themselves, which the game's own code can't report.
// Text here is fixed English on purpose: it must work even when the game's data didn't load.
(function () {
  var errors = [];
  window.addEventListener('error', function (e) {
    var where = e.filename ? ' (' + e.filename.split('/').slice(-2).join('/') + ':' + e.lineno + ')' : '';
    var what = e.message || (e.target && (e.target.src || e.target.href) ? 'Could not load ' + (e.target.src || e.target.href) : 'Unknown error');
    errors.push(what + where);
  }, true);
  window.addEventListener('unhandledrejection', function (e) {
    errors.push(String(e.reason && (e.reason.stack || e.reason.message) || e.reason));
  });
  window.__drakmeirBootErrors = errors;

  // Walks the game's imports from main.js and reports any file that can't be fetched.
  // (When a module fails, the browser only blames main.js; this finds the real file.)
  function findMissing(done) {
    var seen = {};
    var problems = [];
    var queue = [new URL('js/main.js', location.href).href];
    function next() {
      if (!queue.length || Object.keys(seen).length > 150) { done(problems); return; }
      var url = queue.shift();
      if (seen[url]) { next(); return; }
      seen[url] = true;
      fetch(url, { cache: 'no-cache' }).then(function (res) {
        if (!res.ok) { problems.push('Missing: ' + url + ' (HTTP ' + res.status + ')'); next(); return; }
        return res.text().then(function (text) {
          var re = /(?:import|export)[^'"]*?from\s*['"](\.{1,2}\/[^'"]+)['"]/g;
          var m;
          while ((m = re.exec(text))) queue.push(new URL(m[1], url).href);
          next();
        });
      }).catch(function (err) { problems.push('Could not fetch ' + url + ': ' + err); next(); });
    }
    next();
  }

  setTimeout(function () {
    if (window.__drakmeirBoot) return; // the game started (or showed its own error)
    findMissing(function (problems) { show(problems); });
  }, 8000);

  function show(problems) {
    var root = document.getElementById('game');
    if (!root) return;
    var box = document.createElement('div');
    box.className = 'title-screen';
    var h = document.createElement('h1');
    h.className = 'title';
    h.textContent = 'The game did not start';
    var p = document.createElement('p');
    p.textContent = 'Try reloading with Ctrl+Shift+R. If it still fails, send this to the developer:';
    var pre = document.createElement('pre');
    pre.className = 'boot-report';
    var lines = problems.concat(errors);
    pre.textContent = (lines.length ? lines.join('\n') : 'No error was reported; something is still loading.')
      + '\n\n' + location.href + '\n' + navigator.userAgent;
    box.appendChild(h);
    box.appendChild(p);
    box.appendChild(pre);
    root.replaceChildren(box);
  }
})();
