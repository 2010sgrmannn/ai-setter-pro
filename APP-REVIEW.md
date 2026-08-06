# Meta App Review Kit — go live without testers

Goal: Advanced Access for the three Instagram Business Login permissions so **any**
client can tap Connect and log in — no tester invites, ever.

Until approval lands, tester invites remain the only way an account can connect.
Use them for João + current clients while the review runs in parallel.

---

## 1. Pre-flight — App settings → Basic (all required before submission)

| Field | Value |
|---|---|
| App icon | 1024×1024 PNG (make one from the Sugachi "S" mark) |
| Category | Business and pages (or Messaging) |
| Privacy Policy URL | `https://ai-setter-pro-production-64f3.up.railway.app/privacy` ✅ live |
| Terms of Service URL | `https://ai-setter-pro-production-64f3.up.railway.app/terms` ✅ live |
| Data Deletion | Callback: `https://ai-setter-pro-production-64f3.up.railway.app/instagram/data-deletion` ✅ live (or instructions URL `/data-deletion`) |
| App domain | `ai-setter-pro-production-64f3.up.railway.app` |

Also under the Instagram use case → business login settings (already done):
redirect URI + deauthorize callback + data deletion callback.

## 2. Business verification

Advanced Access for business permissions generally requires a **verified business
portfolio** connected to the app (Settings → Basic → connect Business Manager).
Documents: legal business name, address, phone, and a domain or utility proof.
If Paul's own entity is a problem, Colossum Group (the entity behind the Railway
account) or João's registered business both work — the verified business does NOT
have to own the Instagram accounts that later connect.

Expect days-to-weeks; it can run in parallel with permission review.

## 3. Permissions to request (Advanced Access)

Request these three under App Review → Permissions and features:

### instagram_business_basic
> Our app is a customer-conversation dashboard ("Sugachi") for coaches and
> creators who sell through Instagram DMs. We use instagram_business_basic to
> identify the connected professional account (id, username) after the account
> owner completes Instagram Business Login, so their inbox is linked to the
> correct workspace and displayed under their own handle.

### instagram_business_manage_messages
> Account owners connect their own professional Instagram account to manage
> their direct messages from our web dashboard. We use
> instagram_business_manage_messages to (1) receive the account's incoming DMs
> via webhooks and display them in the account owner's inbox, (2) let the
> account owner reply from the dashboard, including AI-assisted draft replies
> the owner reviews, and (3) send delayed follow-up replies the owner has
> configured. Messages are only sent within Meta's standard messaging window
> and policies, on behalf of the authenticated account owner, to users who
> messaged the account first.

### instagram_business_manage_comments
> Account owners can configure keyword rules (e.g. a lead comments "GUIDE" on
> their post) so our app replies to that comment via private reply with
> content the account owner wrote. We use instagram_business_manage_comments
> to receive comment webhooks on the owner's own media and send the owner's
> configured private reply. No comments are read or answered on accounts that
> have not completed Instagram Business Login.

## 4. Screencast script (the part reviewers actually judge)

Record ONE video (screen + no audio needed, 2–4 min) using a **tester account
that is a real professional IG account**. Show, in order:

1. Browser: open the dashboard `/dashboard/`, show the Playbook page → click
   **Connect Instagram** → Instagram Business Login screen → log in → approve
   the three permissions → land back on the dashboard showing
   "@handle connected".
2. Phone (or second browser): from a different personal IG account, send a DM
   to the connected professional account.
3. Dashboard: the message appears in the Inbox thread (this demonstrates
   messages webhooks + basic).
4. Dashboard: type a reply in the composer, hit Send; phone shows the reply
   arriving in the DM thread (manage_messages).
5. Phone: comment the configured keyword on one of the professional account's
   posts; show the private reply DM arriving (manage_comments). Configure the
   keyword on the Automations page on camera first.
6. End on the dashboard's Playbook page showing the connected chip.

Upload the same flow's URLs in the review form: platform = Web, app URL =
`https://ai-setter-pro-production-64f3.up.railway.app/dashboard/`.

**Reviewer test credentials:** create a tester IG professional account you
control, connect it, and supply its IG username + password in the review form
(Meta insists on being able to reproduce the flow themselves; never supply a
real client's credentials).

## 5. Common rejection reasons (avoid up front)

- Screencast doesn't show the actual login dialog → always start from the
  Connect click.
- Permission requested but not demonstrated → the video must show all three.
- App in a state reviewers can't reproduce → the supplied test account must be
  pre-invited as a tester and the dashboard reachable (no DASHBOARD_KEY, or
  supply the key in reviewer notes).
- Generic use-case text → the texts above are specific; don't shorten them to
  one line.
- Privacy policy 404 → ours is live; don't change the Railway URL mid-review.

## 6. After approval

- Flip the app to **Live** (Publish). Tester invites are no longer needed —
  any professional IG account can connect via `/connect/:clientId`.
- Existing tester connections keep working; tokens continue auto-refreshing.
- Keep the compliance endpoints (`/privacy`, `/terms`, `/instagram/deauthorize`,
  `/instagram/data-deletion`) — Meta re-checks them periodically.
