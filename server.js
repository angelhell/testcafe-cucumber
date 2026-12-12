const http = require('http');
const fs = require('fs');
const path = require('path');
const {execFile} = require('child_process');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const ROOT_DIR = __dirname;
const FEATURES_DIR = path.join(ROOT_DIR, 'features');
const REPORTS_DIR = path.join(ROOT_DIR, 'reports');
const REPORT_FILE = path.join(REPORTS_DIR, 'report.json');
const CUCUMBER_BIN = path.join(ROOT_DIR, 'node_modules', '.bin', 'cucumber-js');

function ensureReportsDir() {
    if (!fs.existsSync(REPORTS_DIR)) {
        fs.mkdirSync(REPORTS_DIR, {recursive: true});
    }
}

function listFeatureFiles() {
    if (!fs.existsSync(FEATURES_DIR)) {
        return [];
    }
    return fs.readdirSync(FEATURES_DIR)
        .filter((file) => file.endsWith('.feature'))
        .sort()
        .map((file) => ({
            name: file,
            path: `features/${file}`,
            content: fs.readFileSync(path.join(FEATURES_DIR, file), 'utf8'),
        }));
}

function listStepDefinitions() {
    const stepsDir = path.join(FEATURES_DIR, 'step_definitions');
    if (!fs.existsSync(stepsDir)) {
        return [];
    }
    return fs.readdirSync(stepsDir)
        .filter((file) => file.endsWith('.js'))
        .sort()
        .map((file) => `features/step_definitions/${file}`);
}

function readReport() {
    if (!fs.existsSync(REPORT_FILE)) {
        return null;
    }
    try {
        return JSON.parse(fs.readFileSync(REPORT_FILE, 'utf8'));
    } catch (err) {
        return null;
    }
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function runCucumber(mode) {
    return new Promise((resolve) => {
        ensureReportsDir();
        const args = [];
        if (mode === 'dry') {
            args.push('--dry-run');
        }
        args.push('--format', 'json:./reports/report.json');
        if (mode === 'chrome-headless') {
            args.push('--world-parameters', JSON.stringify({browser: 'chrome:headless'}));
        }

        execFile(CUCUMBER_BIN, args, {cwd: ROOT_DIR, timeout: 25000}, (error, stdout, stderr) => {
            const output = [stdout, stderr].filter(Boolean).join('\n').trim();
            resolve({
                mode,
                exitCode: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
                output: output || (error ? error.message : 'Completed with no console output.'),
                report: readReport(),
            });
        });
    });
}

function renderHtml() {
    const features = listFeatureFiles();
    const stepDefs = listStepDefinitions();
    const featureCards = features.map((f) => `
      <section class="card">
        <h3>${escapeHtml(f.path)}</h3>
        <pre>${escapeHtml(f.content)}</pre>
      </section>
    `).join('');

    const stepList = stepDefs.map((s) => `<li><code>${escapeHtml(s)}</code></li>`).join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>testcafe-cucumber</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 920px; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; color: #1f2937; background: #f9fafb; }
    h1, h2, h3 { margin-top: 0; color: #111827; }
    .header { margin-bottom: 1.5rem; border-bottom: 1px solid #e5e7eb; padding-bottom: 1rem; }
    .actions { display: flex; gap: 0.75rem; flex-wrap: wrap; margin: 1rem 0; }
    button { background: #111827; color: #ffffff; border: none; border-radius: 6px; padding: 0.6rem 1rem; font-size: 0.9rem; cursor: pointer; }
    button.secondary { background: #374151; }
    button:disabled { opacity: 0.6; cursor: not-allowed; }
    .card { background: #ffffff; border: 1px solid #e5e7eb; border-radius: 8px; padding: 1rem 1.25rem; margin-bottom: 1rem; }
    pre { background: #f3f4f6; padding: 0.75rem; border-radius: 6px; overflow-x: auto; font-size: 0.85rem; margin: 0.5rem 0 0; white-space: pre-wrap; }
    .note { font-size: 0.875rem; color: #4b5563; }
    code { background: #f3f4f6; padding: 0.1rem 0.35rem; border-radius: 4px; }
  </style>
</head>
<body>
  <div class="header">
    <h1>testcafe-cucumber</h1>
    <p>Integration of TestCafe and CucumberJS.</p>
    <div class="actions">
      <button id="btn-dry" onclick="triggerRun('dry')">Run Cucumber Dry-Run (Validate Features &amp; Steps)</button>
      <button id="btn-test" class="secondary" onclick="triggerRun('chrome-headless')">Run TestCafe + Cucumber (Headless Chrome)</button>
    </div>
    <p class="note">Note: Dry-run validates all Gherkin feature files and step definitions without launching a browser. Full TestCafe execution requires Chrome/Firefox installed in the runtime.</p>
  </div>

  <section class="card" id="output-card" style="display:none;">
    <h3>Execution Output (<span id="exit-code"></span>)</h3>
    <pre id="run-output"></pre>
  </section>

  <h2>Features (${features.length})</h2>
  ${featureCards}

  <section class="card">
    <h3>Step Definitions</h3>
    <ul>${stepList}</ul>
  </section>

  <script>
    async function triggerRun(mode) {
      const btnDry = document.getElementById('btn-dry');
      const btnTest = document.getElementById('btn-test');
      const card = document.getElementById('output-card');
      const out = document.getElementById('run-output');
      const exitEl = document.getElementById('exit-code');
      btnDry.disabled = true;
      btnTest.disabled = true;
      card.style.display = 'block';
      exitEl.textContent = 'running...';
      out.textContent = 'Running cucumber-js...';
      try {
        const res = await fetch('/api/run?mode=' + encodeURIComponent(mode), { method: 'POST' });
        const data = await res.json();
        exitEl.textContent = 'exit code ' + data.exitCode;
        out.textContent = JSON.stringify({ exitCode: data.exitCode, output: data.output, reportFeatures: data.report ? data.report.length : 0 }, null, 2);
      } catch (err) {
        exitEl.textContent = 'error';
        out.textContent = String(err);
      } finally {
        btnDry.disabled = false;
        btnTest.disabled = false;
      }
    }
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
    const parsed = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'GET' && parsed.pathname === '/health') {
        res.writeHead(200, {'Content-Type': 'application/json'});
        res.end(JSON.stringify({ok: true}));
        return;
    }

    if (req.method === 'GET' && parsed.pathname === '/api/features') {
        res.writeHead(200, {'Content-Type': 'application/json'});
        res.end(JSON.stringify({features: listFeatureFiles(), stepDefinitions: listStepDefinitions()}));
        return;
    }

    if (req.method === 'GET' && parsed.pathname === '/api/report') {
        res.writeHead(200, {'Content-Type': 'application/json'});
        res.end(JSON.stringify({report: readReport()}));
        return;
    }

    if (req.method === 'POST' && parsed.pathname === '/api/run') {
        const modeParam = parsed.searchParams.get('mode');
        const mode = modeParam === 'chrome-headless' ? 'chrome-headless' : 'dry';
        const result = await runCucumber(mode);
        res.writeHead(200, {'Content-Type': 'application/json'});
        res.end(JSON.stringify(result));
        return;
    }

    if (req.method === 'GET' && parsed.pathname === '/') {
        res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
        res.end(renderHtml());
        return;
    }

    res.writeHead(404, {'Content-Type': 'application/json'});
    res.end(JSON.stringify({error: 'Not found'}));
});

server.listen(PORT, HOST, () => {
    console.log(`testcafe-cucumber server listening on http://${HOST}:${PORT}`);
});
