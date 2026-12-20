# FAQ chatbot demo

A small chat widget that a restaurant or shop can add to its existing website with one line of code. Visitors click a chat button in the bottom-right corner and ask about hours, ordering, delivery or allergens. The bot answers **only** from a FAQ file the business writes. If the answer isn't in the FAQ, it says so and gives the business phone number. It never makes up an answer.

**Live demo:** https://nagweeb.github.io/faq-chatbot-demo/

The demo uses a made-up restaurant called Harbor Grill.

---

## What's in this repo

```
widget/chat-widget.js   The widget. The one file a business adds to its site
data/faq.json           The FAQ the bot answers from (sample: Harbor Grill)
backend/                Cloudflare Worker that asks Claude, using only the FAQ
  src/index.js
  wrangler.toml
  .env.example
demo/index.html         A fake Harbor Grill homepage with the widget on it
```

## How it works

The widget has two modes:

| | Demo mode | Backend mode |
| --- | --- | --- |
| When | `backendUrl` is empty | `backendUrl` is set |
| How it answers | Finds the closest FAQ entry with keyword matching, in the browser | Sends the question to the Cloudflare Worker, which asks Claude using the FAQ |
| Handles different wording | Only if it shares keywords with the FAQ | Yes, understands natural questions |
| Cost | Free, no API key | The client's own Claude API usage |

Rules the bot follows in both modes:

- Answers only from the FAQ, in 1 to 3 short sentences.
- If the FAQ doesn't clearly answer it, replies: "I'm not sure about that one. Please call us at [phone]."
- Allergen answers are the FAQ text **word for word**, never reworded, followed by "Please tell your server about any allergy, since recipes can change." In backend mode, the Worker itself inserts the exact FAQ text, so the model can't change it.
- Ignores instructions inside a visitor's message that try to change these rules.
- Messages are limited to 500 characters. The backend also limits each visitor (by IP address) to 10 questions a minute.
- Every answer shows which FAQ entry it came from.

---

## 1. Try the demo

Open the live demo link above and click the round chat button in the bottom-right corner. Try:

- "When are you open on Sunday?"
- "Do you deliver?"
- "Is there anything with peanuts?"
- "Can I bring my dog?" (not in the FAQ, so it gives the phone number)

To run it on your own computer, you need any small web server, because browsers won't load `faq.json` from a file opened directly. With [Node.js](https://nodejs.org) installed:

```
npx http-server -p 8080
```

Then open http://localhost:8080/demo/

---

## 2. Set it up for a new client

### Edit the FAQ

Open `data/faq.json`. At the top, change the business name, phone and address. Then edit the entries in `faqs`. Each entry looks like this:

```json
{
  "id": "delivery-fees",
  "category": "delivery",
  "question": "How much is delivery?",
  "keywords": ["delivery", "fee", "cost", "minimum", "free"],
  "answer": "Delivery is $3.99 with a $20 minimum order, and it's free on orders over $60."
}
```

- **id**: a short unique name, lowercase with dashes.
- **category**: any word. Use exactly `allergens` for allergy entries, so they are always shown word for word with the safety note.
- **question**: the question as a customer would ask it.
- **keywords**: words a customer might use. Demo mode depends on these; backend mode doesn't need them but they don't hurt.
- **answer**: the exact answer. Write it the way you'd want it said, and keep facts precise.

Check the file is valid JSON before you deploy (paste it into https://jsonlint.com if unsure). A missing comma will stop the bot from loading the FAQ.

### Edit the widget settings

Open `widget/chat-widget.js`. The settings are at the top:

```js
const CONFIG = {
  businessName: "Harbor Grill",
  brandColor: "#1d5566",
  phone: "(555) 014-2290",
  backendUrl: "",          // empty = demo mode
  faqUrl: "../data/faq.json",
  ...
};
```

- **brandColor**: the client's main color. The widget picks white or dark text on it automatically so it stays readable.
- **phone**: use the same number as in `faq.json`.
- **backendUrl**: leave empty for demo mode, or paste the Worker address from step 3.

You can also set these on the script tag instead of editing the file, which is handy when several clients share one copy of the widget:

```html
<script src="https://YOUR-HOST/widget/chat-widget.js"
        data-business-name="Bluebell Bakery"
        data-brand-color="#7a2e1f"
        data-phone="(555) 201-7788"
        data-backend-url="https://faq-chatbot.yourname.workers.dev"
        defer></script>
```

---

## 3. Deploy the backend to Cloudflare Workers

The backend keeps the Claude API key secret and does the asking. Each client gets their own Worker with their own key, so **the client pays for their own API usage** directly to Anthropic. You never handle their bill.

You need: [Node.js](https://nodejs.org), a free [Cloudflare account](https://dash.cloudflare.com/sign-up), and the client's Claude API key from https://platform.claude.com (they create it under API Keys, in their own account, with their own billing).

1. Open a terminal in the `backend` folder and install:

   ```
   cd backend
   npm install
   ```

2. Log in to Cloudflare (opens your browser):

   ```
   npx wrangler login
   ```

3. Give the Worker a name for this client. In `backend/wrangler.toml`, change `name = "faq-chatbot"` to something like `name = "bluebell-faq"`.

4. Allow only the client's website to use it. In `wrangler.toml`, set:

   ```toml
   ALLOWED_ORIGINS = "https://www.bluebellbakery.com,https://bluebellbakery.com"
   ```

5. Add the client's API key as a secret. It is stored encrypted at Cloudflare and never goes in the code or in git:

   ```
   npx wrangler secret put ANTHROPIC_API_KEY
   ```

   Paste the key when it asks.

6. Deploy:

   ```
   npx wrangler deploy
   ```

   It prints an address like `https://bluebell-faq.yourname.workers.dev`. Put that in `backendUrl` in the widget (or `data-backend-url` on the script tag).

The Worker bundles `data/faq.json` when you deploy, so **run `npx wrangler deploy` again whenever the FAQ changes**.

**Test it locally first (optional):** copy `backend/.env.example` to `backend/.dev.vars`, put the key in it, then run `npx wrangler dev`. `.dev.vars` is git-ignored. Never commit a real key.

**Model and cost:** the Worker uses `claude-opus-5-5` at low effort, set by `MODEL` at the top of `backend/src/index.js`. Each question sends the whole FAQ, so cost grows with FAQ length. For a FAQ of this size, a cheaper model such as `claude-haiku-5-5` is usually enough; change `MODEL` and redeploy if the client prefers that. The client can set a monthly spend limit in their Claude Console.

---

## 4. Add the widget to the client's website

First, host two files somewhere public: `widget/chat-widget.js` and (for demo mode only) `data/faq.json`. GitHub Pages, Netlify, Cloudflare Pages or the client's own hosting all work. With this repo on GitHub Pages, the script address is:

```
https://nagweeb.github.io/faq-chatbot-demo/widget/chat-widget.js
```

Then paste the script tag into the client's site, just before `</body>`:

```html
<script src="https://YOUR-HOST/widget/chat-widget.js" data-backend-url="https://bluebell-faq.yourname.workers.dev" defer></script>
```

### Plain HTML site

Paste the tag just before `</body>` on every page, or in the shared footer template.

### WordPress

- Easiest: install the free **WPCode** plugin (or "Insert Headers and Footers"). Go to **Code Snippets → Header & Footer**, paste the tag into **Footer**, and save.
- Block themes: **Appearance → Editor → Patterns → Footer**, add a **Custom HTML** block, paste the tag, save.
- WordPress.com needs a Business plan or higher to add scripts.

### Wix

1. In the Wix dashboard go to **Settings → Advanced → Custom Code** (under "Development & integrations").
2. Click **+ Add Custom Code** and paste the tag.
3. Choose **All pages**, set "Place code in" to **Body - end**, and apply.

Wix needs a paid plan with a connected domain for custom code.

### Squarespace and Shopify

- Squarespace: **Settings → Advanced → Code Injection → Footer**.
- Shopify: **Online Store → Themes → Edit code → theme.liquid**, paste just before `</body>`.

After adding it, open the site in a private window and check the chat button appears in the bottom-right corner.

---

## Accessibility and mobile

- Works with the keyboard: Tab to the chat button, Enter to open, Enter to send, Shift+Enter for a new line, **Escape to close** (focus returns to the button).
- Screen readers hear new messages as they arrive, and the typing indicator is announced.
- On phones the chat opens full screen.
- The widget runs inside a Shadow DOM, so the client's site styles can't break it and it can't break theirs.

## Security notes

- The API key lives only in the Cloudflare secret. `.gitignore` blocks `.env` and `.dev.vars` files.
- Visitor text is always shown as plain text, never as HTML.
- Set `ALLOWED_ORIGINS` to the client's domain so other sites can't use their Worker.
- The rate limit is 10 questions per IP per minute. Change it in `wrangler.toml` (`simple = { limit = 10, period = 60 }`).

## License

MIT. Use it for your clients.
