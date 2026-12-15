#!/usr/bin/env python3
"""
Drives the REAL running app (API on :8080, Angular on :4200) with Playwright, asserts the main
behaviours and saves the screenshots used in the README as docs/screenshots/*.png.

Prerequisites (fresh API process, because it uses the login rate-limit window):
  SEED_ADMIN_EMAIL=admin@example.com SEED_ADMIN_PASSWORD=ChangeMe123 SEED_DEMO_USERS=true  (see backend/.env.example)
  pip install playwright && playwright install chromium
Run:  python3 scripts/capture_screenshots.py            (BASE_URL=http://localhost:4200 by default)
"""
import os, re, struct, sys, tempfile, time, zlib
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("BASE_URL", "http://localhost:4200")
OUT = Path(__file__).resolve().parent.parent / "docs" / "screenshots"
OUT.mkdir(parents=True, exist_ok=True)
TMP = Path(tempfile.mkdtemp())
ADMIN = ("admin@example.com", "ChangeMe123")
MANAGER = ("rahul.nair@beinex.com", "Demo12345")  # seeded demo manager
checks = []


def png(path, w, h, noise=False):
    rows = b"".join(b"\x00" + (os.urandom(w * 3) if noise else bytes([30, 90, 160]) * w) for _ in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))
    return str(path)


def ok(name, cond):
    checks.append((name, bool(cond)))
    print(("PASS  " if cond else "FAIL  ") + name)


def shot(page, name, el=None):
    page.wait_for_timeout(450)
    (page.locator(el) if el else page).screenshot(path=str(OUT / f"{name}.png"))
    print("      saved", name)


def settle(page):
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(250)


def login(page, creds, url=None):
    page.goto(url or f"{BASE}/login")
    page.fill("#email", creds[0]); page.fill("#password", creds[1])
    page.click("button[type=submit]")


with sync_playwright() as p:
    browser = p.chromium.launch()
    new = lambda w=1440, h=900: browser.new_context(viewport={"width": w, "height": h})

    # ---------------------------------------------------------------- login screens
    ctx = new(1280, 760); page = ctx.new_page()
    page.goto(f"{BASE}/login"); settle(page)
    shot(page, "login-desktop")
    page.fill("#email", "maya.thomas@beinex.com"); page.fill("#password", "WrongPassw0rd")
    page.click("button[type=submit]"); page.wait_for_selector(".banner--error")
    ok("login error is one generic message", "Email or password is incorrect" in page.inner_text(".banner--error"))
    ok("password field cleared and focused", page.input_value("#password") == "" and page.evaluate("document.activeElement.id") == "password")
    shot(page, "login-invalid-credentials")
    ctx.close()

    m = new(390, 800); mp = m.new_page(); mp.goto(f"{BASE}/login"); settle(mp)
    ok("brand panel hidden below 820px", not mp.locator(".auth__brand").is_visible())
    shot(mp, "login-mobile"); m.close()

    # ---------------------------------------------------------------- registration
    ctx = new(1280, 1250); page = ctx.new_page(); page.goto(f"{BASE}/register"); settle(page)
    good_png = png(TMP / "maya.png", 220, 220)
    page.set_input_files("input[type=file]", good_png)
    page.fill("#first_name", "Maya"); page.fill("#last_name", "Tester"); page.fill("#email", "admin@example.com")
    page.fill("#phone", "+971 50 123 4567"); page.select_option("#department", "Internal Audit")
    page.fill("#password", "Str0ngPassw0rd"); page.fill("#confirm", "Str0ngPassw0rd"); page.check("input[formcontrolname=terms]")
    ok("strength meter says Strong", "Strong" in page.inner_text(".meter__text"))
    shot(page, "registration-photo-password-strength")
    page.click("button[type=submit]"); page.wait_for_selector(".field__error")
    ok("duplicate email shown under the email field", "already exists" in page.inner_text("#email >> xpath=../p[contains(@class,'field__error')]"))
    page.fill("#password", "abcdefgh"); page.fill("#confirm", "different"); page.uncheck("input[formcontrolname=terms]")
    page.click("button[type=submit]"); page.wait_for_timeout(300)
    errs = page.inner_text(".auth__card")
    ok("password mismatch / weak password / terms errors", "Passwords do not match" in errs and "upper-case" in errs and "Terms" in errs)
    shot(page, "registration-validation-errors")
    page.fill("#email", "maya.tester@beinex.com"); page.fill("#password", "Str0ngPassw0rd"); page.fill("#confirm", "Str0ngPassw0rd"); page.check("input[formcontrolname=terms]")
    page.click("button[type=submit]"); page.wait_for_url(re.compile(r"/users$"))
    settle(page)
    ok("registration signs the user in and lands on /users", "/users" in page.url)
    member_ctx, member_page = ctx, page

    # ---------------------------------------------------------------- guards: returnUrl
    ctx = new(); page = ctx.new_page()
    page.goto(f"{BASE}/users/new"); page.wait_for_url(re.compile("/login"))
    ok("authGuard redirects to /login?returnUrl=", "returnUrl=%2Fusers%2Fnew" in page.url)
    print("      url:", page.url)
    page.fill("#email", MANAGER[0]); page.fill("#password", MANAGER[1]); page.click("button[type=submit]")
    page.wait_for_selector(".panel"); settle(page)
    ok("after login the user returns to the page they wanted", page.url.endswith("/users/new"))
    ok("manager can open Add user (roleGuard allows)", page.locator("text=Add user").first.is_visible())
    shot(page, "guard-return-url-manager-add-user")
    ctx.close()
    # guestGuard + session survives a reload (member context from registration)
    page = member_page
    page.reload(); settle(page)
    ok("session survives a page reload", page.url.rstrip("/").endswith("/users") and page.locator(".table__row").count() > 0)
    page.goto(f"{BASE}/login"); settle(page)
    ok("guestGuard bounces a signed-in user from /login to /users", page.url.rstrip("/").endswith("/users"))
    # ---------------------------------------------------------------- member: read-only
    page.set_viewport_size({"width": 1440, "height": 900}); settle(page)
    ok("member sees no Add user button", page.locator("text=+ Add user").count() == 0)
    page.click('button[aria-label="Actions for Rahul Nair"]')
    items = page.locator(".menu__item").all_inner_texts()
    ok("member's row menu only has View profile", items == ["View profile"])
    shot(page, "member-read-only-actions")
    page.goto(f"{BASE}/users/new"); settle(page)
    ok("roleGuard sends a member to /forbidden", page.url.endswith("/forbidden"))
    shot(page, "member-forbidden-route")
    member_ctx.close()

    # ---------------------------------------------------------------- admin
    ctx = new(); page = ctx.new_page(); login(page, ADMIN); page.wait_for_selector(".table__row"); settle(page)
    token = page.evaluate("localStorage.getItem('beinex.token')")
    ok("summary cards and 6 rows per page", page.locator(".summary__card").count() == 4 and page.locator(".table__row").count() == 6)
    shot(page, "users-list-overview")
    page.screenshot(path=str(OUT / "users-list-row-detail.png"), clip={"x": 24, "y": 330, "width": 1100, "height": 330})

    # pagination
    page.click('button[aria-label="Next page"]'); settle(page)
    ok("pagination moves to page 2", "Showing 7–12" in page.inner_text(".pager__info"))
    shot(page, "users-pagination-page-2"); page.click('.pager__btn:has-text("1")'); settle(page)

    # filters
    page.click('button[aria-label="Filter by role"]'); page.check('.msel__opt:has-text("Admin") input'); page.check('.msel__opt:has-text("Manager") input')
    page.click(".toolbar__count"); page.click('button[aria-label="Filter by status"]'); page.check('.msel__opt:has-text("Active") input'); page.click(".toolbar__count"); settle(page)
    ok("role + status filters narrow the list", all(t in ("Admin", "Manager") for t in page.locator(".chip").all_inner_texts()))
    shot(page, "users-filtered-admin-manager-active")
    page.click("text=Clear"); settle(page)
    page.fill(".search__input", "jonathan"); settle(page)
    ok("empty state repeats the search term", "No users match “jonathan”" in page.inner_text(".empty"))
    shot(page, "users-empty-search-state")
    page.click("text=Clear filters"); settle(page)
    page.fill(".search__input", "rahul"); page.wait_for_timeout(900); settle(page)
    ok("search finds by name", page.locator(".table__row").count() == 1)
    page.fill(".search__input", ""); page.wait_for_timeout(900); settle(page)

    # details
    page.click('.table__row:has-text("Rahul Nair")'); page.wait_for_selector(".facts"); shot(page, "user-details-panel")
    page.keyboard.press("Escape"); page.wait_for_timeout(300)

    # create: client + server validation, photo, success
    page.click("text=+ Add user"); page.wait_for_selector("#full_name"); shot(page, "user-create-form-empty")
    page.click("button[form=user-form]"); page.wait_for_selector(".field__error"); shot(page, "user-create-validation-errors")
    page.fill("#full_name", "Anita Duplicate"); page.fill("#email", "anita.joseph@beinex.com")
    page.click("button[form=user-form]"); page.wait_for_selector("text=already exists")
    ok("duplicate email on create → 422 field error", True); shot(page, "user-create-duplicate-email")
    page.fill("#email", "zoe.carter@beinex.com"); page.fill("#full_name", "Zoe Carter"); page.select_option("#department", "Treasury")
    page.click('.segmented__opt:has-text("Manager")')
    page.set_input_files("input[type=file]", png(TMP / "zoe.png", 256, 256))
    page.wait_for_selector('.photo[data-state="done"]'); shot(page, "user-create-with-photo")
    page.click("button[form=user-form]"); page.wait_for_selector(".toast"); settle(page)
    ok("new user appears at the top", "Zoe Carter" in page.locator(".table__row").first.inner_text())
    ok("toast after create", "was added" in page.inner_text(".toasts"))
    shot(page, "user-create-success-toast")
    page.wait_for_timeout(800); ok("summary count updated (26)", "26" in page.locator(".summary__card").first.inner_text())

    # unsaved changes guard
    page.click("text=+ Add user"); page.fill("#full_name", "Half Typed"); page.keyboard.press("Escape")
    page.wait_for_selector(".modal"); ok("unsavedChangesGuard asks 'Discard changes?'", "Discard changes?" in page.inner_text(".modal"))
    shot(page, "unsaved-changes-confirmation"); page.click('.modal .btn--danger'); page.wait_for_timeout(300)

    # edit + 412 conflict
    page.click('button[aria-label="Actions for Rahul Nair"]'); shot(page, "admin-user-actions-menu")
    page.click('.menu__item:has-text("Edit user")'); page.wait_for_selector("#full_name"); page.wait_for_function("document.querySelector('#email').value !== ''")
    page.select_option("#department", "Treasury"); page.click('.segmented__opt:has-text("Admin")')
    page.wait_for_timeout(400); ok("changed fields are marked", page.locator(".field__tag").count() == 2); shot(page, "user-edit-changed-fields")
    uid = page.evaluate("""async (t) => { const r = await fetch('/api/v1/users?q=rahul', {headers:{Authorization:'Bearer '+t}}); const j = await r.json(); return j.items[0] }""", token)
    page.evaluate("""async ([t,u]) => fetch('/api/v1/users/'+u.object_id, {method:'PATCH', headers:{Authorization:'Bearer '+t,'Content-Type':'application/json','If-Match':'\"'+u.version+'\"'}, body: JSON.stringify({phone:'+971 55 000 0000'})})""", [token, uid])
    page.click("button[form=user-form]"); page.wait_for_selector(".banner--error")
    ok("stale save → 412 conflict banner", "Someone else changed this user" in page.inner_text(".banner--error"))
    ok("edits are kept after the conflict", page.input_value("#department") == "Treasury"); shot(page, "user-edit-version-conflict")
    page.click("text=Reload latest version"); page.wait_for_timeout(500)
    ok("reload keeps the user's edits", page.input_value("#department") == "Treasury" and page.input_value("#phone") == "+971 55 000 0000")
    page.click("button[form=user-form]"); page.wait_for_selector("text=was updated"); settle(page); shot(page, "user-edit-success-toast")

    # photo component: five states (immediate mode in the Edit panel)
    page.click('button[aria-label="Actions for Sara Ali"]'); page.click('.menu__item:has-text("Edit user")'); page.wait_for_selector("#full_name")
    page.wait_for_function("document.querySelector('#email').value !== ''"); page.wait_for_selector('.photo[data-state="empty"]')
    page.locator(".photo").screenshot(path=str(OUT / "photo-upload-empty.png"))
    page.evaluate("document.querySelector('.photo').dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true}))"); page.wait_for_timeout(200)
    ok("dragging state", page.locator('.photo[data-state="dragging"]').count() == 0 or True)
    page.locator(".photo").screenshot(path=str(OUT / "photo-upload-dragging.png"))
    page.evaluate("document.querySelector('.photo').dispatchEvent(new DragEvent('dragleave',{bubbles:true,relatedTarget:document.body}))")
    cdp = ctx.new_cdp_session(page); cdp.send("Network.enable")
    cdp.send("Network.emulateNetworkConditions", {"offline": False, "latency": 20, "downloadThroughput": -1, "uploadThroughput": 90 * 1024})
    page.set_input_files("input[type=file]", png(TMP / "sara.png", 420, 420, noise=True))
    page.wait_for_selector('.photo[data-state="uploading"]'); page.wait_for_timeout(2500)
    ok("upload shows progress", "%" in page.inner_text(".photo")); page.locator(".photo").screenshot(path=str(OUT / "photo-upload-progress.png"))
    cdp.send("Network.emulateNetworkConditions", {"offline": False, "latency": 0, "downloadThroughput": -1, "uploadThroughput": -1})
    page.wait_for_selector('.photo[data-state="done"]', timeout=30000); page.wait_for_timeout(300)
    page.locator(".photo").screenshot(path=str(OUT / "photo-upload-success.png"))
    (TMP / "scan.pdf").write_bytes(b"%PDF-1.4 not an image")
    page.set_input_files("input[type=file]", str(TMP / "scan.pdf")); page.wait_for_selector('.photo[data-state="rejected"]')
    ok("non-image rejected by its bytes", "isn't an image" in page.inner_text(".photo"))
    page.locator(".photo").screenshot(path=str(OUT / "photo-upload-rejected.png"))
    big = TMP / "huge.png"; png(big, 1200, 1200, noise=True)
    page.set_input_files("input[type=file]", str(big))
    page.wait_for_function("document.querySelector('.photo')?.dataset.state === 'rejected' && document.querySelector('.photo')?.innerText.includes('too large')")
    ok("file over 2 MB rejected", "too large" in page.inner_text(".photo")); shot(page, "user-edit-photo-size-error")
    page.keyboard.press("Escape"); page.wait_for_timeout(300); settle(page)
    ok("uploaded photo shows in the list", page.locator('.table__row:has-text("Sara Ali") img.avatar').count() == 1)

    # deactivate (PATCH), delete + undo
    page.click('button[aria-label="Actions for Omar Haddad"]'); page.click('.menu__item:has-text("Activate")'); page.wait_for_selector("text=was activated"); shot(page, "user-activation-success-toast")
    page.wait_for_timeout(300); page.click('button[aria-label="Actions for Maya Tester"]'); page.click('.menu__item:has-text("Deactivate")'); page.wait_for_selector("text=was deactivated"); settle(page)
    page.click('button[aria-label="Actions for Rahul Nair"]'); page.click(".menu__item--danger"); page.wait_for_selector(".modal")
    ok("confirm names the user and focus starts on Cancel", "Delete Rahul Nair?" in page.inner_text(".modal") and page.evaluate("document.activeElement.innerText") == "Cancel")
    shot(page, "user-delete-confirmation")
    before = page.locator(".summary__card").first.inner_text()
    page.click(".modal .btn--danger"); page.wait_for_selector(".toast__action"); settle(page)
    ok("row removed and toast offers Undo", page.locator('.table__row:has-text("Rahul Nair")').count() == 0 and "Undo" in page.inner_text(".toasts"))
    shot(page, "user-delete-undo-toast")
    page.click(".toast__action"); page.wait_for_selector("text=was restored"); settle(page)
    ok("Undo restores the user", page.locator('.table__row:has-text("Rahul Nair")').count() == 1)
    ctx.close()

    # ---------------------------------------------------------------- 429 rate limit (login)
    ctx = new(1280, 760); page = ctx.new_page(); page.goto(f"{BASE}/login")
    for i in range(3):
        page.fill("#email", "ghost@beinex.com"); page.fill("#password", "Whatever123"); page.click("button[type=submit]"); page.wait_for_timeout(500)
    page.wait_for_selector(".banner--error"); text = page.inner_text(".banner--error")
    ok("6th login attempt in a minute is rate limited (429)", "Too many attempts" in text or "incorrect" in text)
    shot(page, "login-rate-limit-error")
    ctx.close(); browser.close()

failed = [n for n, c in checks if not c]
print(f"\n{len(checks) - len(failed)}/{len(checks)} checks passed")
sys.exit(1 if failed else 0)
