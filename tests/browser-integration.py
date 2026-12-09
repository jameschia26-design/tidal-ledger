"""Local-only browser test; run through browser_integration_test.go."""
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from urllib.parse import urlsplit

if not __debug__:
    raise RuntimeError('Python optimization disables test assertions')

from playwright.sync_api import sync_playwright, expect

origin = sys.argv[1]
parsed = urlsplit(origin)
if (parsed.scheme != 'https' or parsed.hostname != '127.0.0.1' or not parsed.port
        or parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment):
    raise ValueError('fixture must be an explicit loopback HTTPS origin')
with tempfile.TemporaryDirectory() as profile, sync_playwright() as p:
    # Launch directly, not via Playwright: its launcher detaches Chromium into a
    # new process group, preventing the Go timeout from cleaning up the tree.
    chrome = subprocess.Popen([p.chromium.executable_path, '--headless', '--no-sandbox',
        '--disable-background-networking', '--disable-component-update', '--no-first-run',
        '--proxy-server=http://' + origin.removeprefix('https://'), '--proxy-bypass-list=127.0.0.1',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
        '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0',
        '--user-data-dir=' + profile, 'about:blank'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        port_file = os.path.join(profile, 'DevToolsActivePort')
        deadline = time.monotonic() + 15
        while not os.path.exists(port_file):
            if chrome.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError('Chromium did not start')
            time.sleep(0.05)
        with open(port_file) as f:
            port = int(f.readline())
        browser = p.chromium.connect_over_cdp(f'http://127.0.0.1:{port}')
        context = browser.new_context(ignore_https_errors=True, service_workers='block')
        requests = []
        blocked = []
        def restrict(route):
            url = route.request.url
            requests.append((route.request.method, url))
            if route.request.is_navigation_request() and url.startswith('https://accounts.google.com/o/oauth2/v2/auth?'):
                # Intercept before network; retain the real URL and query validation in the app.
                route.fulfill(status=302, headers={'Location': origin + '/__fixture/authorize?' + urlsplit(url).query})
            elif url.startswith(origin + '/'):
                route.continue_()
            else:
                blocked.append(url)
                route.abort()
        context.route('**/*', restrict)
        page = context.new_page()
        page.goto(origin)
        expect(page.get_by_role('heading', name='Sign in')).to_be_visible()
        # Real browser sends same-origin Origin; without CSRF this must fail.
        status = page.evaluate("""async () => (await fetch('/api/v1/auth/login', {
            method:'POST', headers:{'Content-Type':'application/json'},
            body:JSON.stringify({email:'browser@example.test',password:'correct horse battery'})
        })).status""")
        assert status == 403, status
        pre_csrf = page.evaluate("async () => (await (await fetch('/api/v1/auth/csrf')).json()).csrf")
        page.get_by_label('Email').fill('browser@example.test')
        page.get_by_label('Password').fill('correct horse battery')
        page.get_by_role('button', name='Continue', exact=True).click()
        expect(page.get_by_role('heading', name='Enter verification code')).to_be_visible()
        assert page.evaluate("async () => (await fetch('/api/v1/auth/me')).status") == 401
        cookies = {c['name']: c for c in context.cookies(origin)}
        challenge = cookies['__Host-sage_challenge']
        assert challenge['secure'] and challenge['httpOnly'] and challenge['sameSite'] == 'Lax' and challenge['path'] == '/'
        assert '__Host-sage_session' not in cookies
        assert '__Host-sage_challenge' not in page.evaluate('document.cookie')
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPSHandler(context=__import__('ssl')._create_unverified_context()))
        with opener.open(origin + '/__fixture/mail', timeout=5) as resp:
            code = resp.read().decode()
        assert len(code) == 6 and code.isdigit()
        page.get_by_role('textbox', name='Verification code').fill(code)
        page.get_by_role('button', name='Verify and continue').click()
        expect(page.get_by_text('browser@example.test · Active workspace')).to_be_visible()
        cookies = {c['name']: c for c in context.cookies(origin)}
        session = cookies['__Host-sage_session']
        assert session['secure'] and session['httpOnly'] and session['sameSite'] == 'Lax' and session['path'] == '/'
        assert '__Host-sage_session' not in page.evaluate('document.cookie')
        assert '__Host-sage_challenge' not in cookies
        # Pre-login CSRF token must not authorize a request after session issuance.
        status = page.evaluate("""async token => {
            const me = await (await fetch('/api/v1/auth/me')).json();
            return (await fetch('/api/v1/auth/logout', {
                method:'POST', headers:{'X-CSRF-Token':token,'X-Session-Binding':me.session_binding}
            })).status;
        }""", pre_csrf)
        assert status == 403, status
        page.reload()
        expect(page.get_by_text('browser@example.test · Active workspace')).to_be_visible()
        page.get_by_role('button', name='Sign out').click()
        expect(page.get_by_role('heading', name='Sign in')).to_be_visible()
        assert page.evaluate("async () => (await fetch('/api/v1/auth/me')).status") == 401
        assert {c['name']: c for c in context.cookies(origin)}['__Host-sage_session']['value'] == session['value']
        # Exercise the real Google button and redirect, replacing only provider navigation.
        for mode in ('denied', 'bad_signature', 'ok'):
            page.goto(origin + '/__fixture/mode?value=' + mode)
            page.goto(origin)
            page.get_by_role('button', name='Continue with Google').click()
            if mode != 'ok':
                expect(page.get_by_role('alert')).to_contain_text('Google sign-in failed')
                assert page.evaluate("async () => (await fetch('/api/v1/auth/me')).status") == 401
                assert 'error=' not in page.url
            else:
                expect(page.get_by_text('google@example.test · Active workspace')).to_be_visible()
                session = {c['name']: c for c in context.cookies(origin)}['__Host-sage_session']
                assert session['secure'] and session['httpOnly'] and session['sameSite'] == 'Lax'
                page.reload()
                expect(page.get_by_text('google@example.test · Active workspace')).to_be_visible()
                page.get_by_role('button', name='Sign out').click()
                expect(page.get_by_role('heading', name='Sign in')).to_be_visible()
                assert page.evaluate("async () => (await fetch('/api/v1/auth/me')).status") == 401
        assert sum(url.startswith('https://accounts.google.com/o/oauth2/v2/auth?') for _, url in requests) == 3
        page.get_by_role('button', name='Enter demo only').click()
        page.get_by_role('button', name='Explore a sample company').first.click()
        page.get_by_role('button', name='Services', exact=True).click()
        page.get_by_role('menuitem', name='Local backup inspector…').click()
        picker = page.get_by_label('Choose inspector backup')
        expect(picker).to_be_disabled()
        # Even if the disabled control is manipulated, the handler rejects the file.
        picker.evaluate('(el) => el.disabled = false')
        picker.set_input_files({'name': 'synthetic.zip', 'mimeType': 'application/zip', 'buffer': b'synthetic'})
        expect(page.get_by_role('alert')).to_contain_text('Open the local inspector')
        assert not any(url.startswith(origin + '/inspect') for _, url in requests)
        assert not blocked, blocked
        browser.close()
        print('PASS: browser password and simulated Google auth, errors, CSRF, session logout, demo inspector guard')
    finally:
        chrome.terminate()
        try:
            chrome.wait(timeout=5)
        except subprocess.TimeoutExpired:
            chrome.kill()
            chrome.wait(timeout=5)
