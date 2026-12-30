from playwright.sync_api import sync_playwright, expect
from pathlib import Path
import secrets, hashlib, os, subprocess, shutil, socket
from urllib.request import urlopen
import time

os.chdir(Path(__file__).resolve().parent)
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = str(sock.getsockname()[1])
origin = "http://127.0.0.1:" + port
claim = secrets.token_hex(32)
subprocess.run(
    ["node", "build.mjs"],
    env={
        **os.environ,
        "CAMPUS_OWNER_SHA256": hashlib.sha256(claim.encode()).hexdigest(),
    },
    check=True,
)
server = subprocess.Popen(["node", "preview.mjs", "--port", port])
try:
    for _ in range(100):
        try:
            with urlopen(origin, timeout=1) as r:
                if r.status == 200:
                    break
        except OSError:
            time.sleep(0.05)
    else:
        raise RuntimeError("Preview did not start")
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv("CHROME_BIN") or shutil.which("chromium"),
            args=["--no-sandbox"],
        )
        errors = []

        def session(name):
            p = browser.new_page(reduced_motion="reduce")
            p.on("pageerror", lambda e: errors.append(str(e)))
            p.on(
                "response",
                lambda r: print(r.status, r.url) if r.status >= 400 else None,
            )
            p.set_default_timeout(5000)
            p.goto(origin + "/")
            p.click("#joinTab")
            pwd = secrets.token_hex(18)
            for k, v in dict(
                name=name,
                email=name + "@example.org",
                whatsapp="+12025550123",
                password1=pwd,
                password2=pwd,
            ).items():
                p.fill("#entry [name=" + k + "]", v)
            p.click("#entry .primary")
            expect(p.locator("#dash")).to_be_visible()
            return p

        o = session("Operator")
        o.click("#account")
        o.click("#claim")
        o.fill("[name=key]", claim)
        o.click("#panel .primary")
        expect(o.locator("#office")).to_be_visible()
        s = session("Seller")
        s.click("#sell")
        s.fill("[name=campus]", "SIMAD")
        s.fill("dialog [name=name]", "Testing shop")
        s.set_input_files("[name=avatar]", "../market/static/img/1.webp")
        s.click("#panel .primary")
        s.click("#product")
        for k, v in dict(
            title="Student bundle",
            description="Essential books and electronics, lightly used.",
            price="28",
            pickup="Main library",
        ).items():
            s.fill("dialog [name=" + k + "]", v)
        for i, k in enumerate(["image", "extra1", "extra2"]):
            s.set_input_files("[name=" + k + "]", f"../market/static/img/{i}.webp")
        s.click("#panel .primary")
        expect(s.locator("#dataTable")).to_contain_text("Student bundle")
        b = session("Buyer")
        b.click("nav [data-page=browse]")
        b.click('#grid [data-id="101"]')
        expect(b.locator(".gallery img")).to_have_count(3)
        b.click("[data-report=listing]")
        b.fill("[name=reason]", "Please verify the photos")
        b.click("#panel .primary")
        expect(b.locator("dialog")).to_be_hidden()
        o.click("#reload")
        o.click(".o-queue [data-inspect=Moderation]")
        o.click("#panel [data-inspect=Listings]")
        o.click("[data-moderate=hide]")
        o.fill("[name=reason]", "Temporary review")
        o.click("#proceed")
        expect(o.locator("dialog")).to_be_hidden()
        o.click("[data-section=Listings]")
        o.click("#office tbody button")
        expect(o.locator('.o-photos img[src^="blob:"]')).to_have_count(3)
        for im in o.locator(".o-photos img").all():
            im.evaluate("img=>img.decode()")
        b.reload()
        expect(b.locator('[data-id="101"]')).to_have_count(0)
        assert not errors, errors
        print(
            "Hosted browser registration, role activation, 3-photo upload, avatar, reporting and private moderation review passed"
        )
        browser.close()
finally:
    server.terminate()
    subprocess.run(["node", "build.mjs"], check=True)
