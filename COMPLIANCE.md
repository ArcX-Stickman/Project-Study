# Children's privacy (COPPA) — what the code does, and what YOU still must do

Project Study includes the technical controls large games use for players under 13 (an age gate, "cabined" accounts, parental consent, and a Parent Dashboard). **Software alone cannot make a website compliant.** COPPA is a US law enforced by the FTC; it also depends on who runs the site, how it's described, and how consent is verified. Fines are large. **If real children will use your site, get an adult (and ideally a lawyer) to review this checklist with you.** If you are under 18, a parent or guardian should be the official operator.

## ✅ Built into the code

| Requirement | How Project Study does it |
|---|---|
| Know who is under 13 | Neutral age gate at sign-up (birth month + year, nothing pre-filled, no hint about the cutoff). A device that once said "under 13" can't retry with an older birthday. Older accounts are asked once. |
| Collect as little as possible from children | Under-13 accounts give only a username, password, birth month/year and a parent's email (used only for consent). Other players see an anonymous nickname, never the username. Kids are told not to use their real name. |
| Direct notice to parents | An email explains what was collected, what's on by default, what needs permission, and links to the Parent Dashboard and privacy policy. |
| Parental consent before social/public/third-party features | Off by default for under-13s: multiplayer with people, friends, skin creation, publishing and uploads, and AI (enforced on the server, not just hidden in the UI). |
| Stronger consent when data leaves the site | AI (data goes to Google/Anthropic) and public publishing need **verified** consent, not just an email click. |
| Parents can review, refuse and delete | Parent Dashboard: change permissions any time, turn everything off, download all data (JSON), and delete the account. |
| Retention limits | Under-13 accounts with no parental answer are deleted (with the parent's email) after 14 days. Uploaded class files are deleted after the lesson is built. |
| No ads, no tracking, no selling data | None of these exist in the app. Don't add analytics or ads without revisiting this. |
| Everyone can access/delete their data | Settings → Your data: download or delete your account. |
| Safety for user-generated content | Reports, moderation tools, bans, and a log (Admin panel). |

## ⚠️ What you must still do (code can't)

1. **Name the operator.** Settings → "Site owner details": a real name/organization and a contact email that someone reads. It appears in the privacy policy and parent emails.
2. **Review and finalize the privacy policy** (`#/privacy`). It is a template that matches how the software works. Make sure it matches how **you** run it (hosting provider, which AI provider, who has access).
3. **Set up real email** so parents actually receive notices: set `SMTP_URL` (and `MAIL_FROM`) in `.env`. Until then, emails only appear in Admin → 📧 Outbox.
4. **Choose a verifiable parental consent method** for the "verified" features (AI, public publishing). FTC-approved methods include a signed consent form, a payment-card transaction, a phone or video call with trained staff, or a checked government ID that is then deleted. Options:
   - Keep AI and publishing **off for under-13s** (the default, and the simplest).
   - Do video-call verification yourself and record it with Admin → 👪 Kids → "Verify parent…".
   - Integrate a consent service built for this (for example, Epic Games' Kids Web Services or similar providers).
5. **Check the AI provider's terms.** Many AI APIs (including Google's free Gemini tier) don't allow use by children, and the free tier may use data to improve its products. Keeping AI off for under-13s avoids this.
6. **Write the documents the 2025 COPPA Rule updates require:** a written data retention policy and a written information security program (who can access data, how it's protected, what happens in a breach).
7. **Host securely:** HTTPS, `NODE_ENV=production`, strong admin password, and regular backups (that you also delete on schedule).
8. **Teen and state laws.** Some US states and other countries (e.g. the UK Age-Appropriate Design Code, the EU GDPR) have extra rules for under-16s/18s. Check where your users are.
