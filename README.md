# Wordloom

Learning new words is easy. Remembering them and actually using them right is the hard part.

Wordloom lets you save the words you don't know, practice them until they stick, and get AI feedback when you try using them in a sentence.

🌐 **Try it live:** [wordloom-wfoe.onrender.com](https://wordloom-wfoe.onrender.com)

![Wordloom home page with today's word and daily review goal](docs/screenshot.png)

## What you can do

- **Save new words:** look up to ten words at once, or add your own definitions
- **Practice them:** flashcards, matching quizzes, fill-in-the-blank and sentence writing
- **Learn from what you read:** paste some text and pick out the words you don't know
- **Find related words:** explore a topic and discover new words around it
- **See your progress:** what's due for review, your activity, and the words you keep getting wrong
- **Try it first:** guests can add up to 5 words and use every feature, then sign up to keep going
- **Remember where you found it:** save the sentence and the book, article or link a word came from
- **Group words into lists:** tag words like "work" or "exam prep" and practice one list at a time
- **Dig deeper:** see similar words, opposites, common pairings and where a word comes from
- **Read it in a story:** get a short AI story that uses your words, then answer questions about it
- **Get AI feedback:** write a sentence with a new word and see if you used it right
- **Practice calendar:** see every day you practiced over the last 20 weeks
- **Daily reminders:** an optional email on days you have words due
- **Install it:** add Wordloom to your home screen, and share words to it from other apps
- **Export your words:** download them as a spreadsheet or a text file

## Tech Stack

| Area | Technologies |
|---|---|
| Frontend | JavaScript, HTML, CSS |
| Backend | Node.js |
| Database | MySQL, mysql2 |
| Authentication | Email and password accounts with email confirmation, password reset, hashed passwords and secure sessions |
| Vocabulary services | Free Dictionary API, Datamuse |
| Optional integrations | OpenAI, Resend |
| Testing | Node.js test runner, GitHub Actions |
| Deployment | Render |

## Getting Started

### Requirements

- Node.js **22.13 or newer**
- npm
- A MySQL database if you want to enable accounts and collection syncing

### Installation

Download or clone this repository, then open a terminal in the project folder.

Install dependencies:

```bash
npm ci
```

Start the application:

```bash
npm start
```

Open **http://127.0.0.1:4173** in your browser.

Guest mode works without database credentials. Account features require the server configuration below.

### Account Configuration

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | MySQL connection string |
| `APP_ORIGIN` | Exact application origin, without a trailing slash |
| `PASSWORD_PEPPER` | Private server secret used to protect password verifiers |
| `DATABASE_CA` | Database provider's CA certificate, when required for TLS verification |

The server reads environment variables directly. A local `.env` file is not loaded automatically; use Node's `--env-file` option when launching the server, or provide the variables through your shell or hosting environment.

Keep `.env` files, database credentials, and API keys out of Git. A committed `.env.example` should contain placeholder values only.

## Using Wordloom

1. Look up unfamiliar words or add a word with your own definition.
2. Save words to your collection.
3. Practice with flashcards, quizzes, cloze prompts, or sentence writing.
4. Return to words that are due for review.
5. Check your activity and revisit difficult words.
6. Export a JSON backup to keep a separate copy of your collection.

## Accounts and Saving

**Guest mode** lets you try Wordloom with up to 5 words, kept in this browser until you sign in.

**Account mode**, when configured, stores collections and review history in MySQL only. When a guest signs up or signs in, their trial words and practice history move into the account automatically.

Offline account changes retry while the page is open. If concurrent updates conflict, Wordloom asks which version to keep rather than silently merging them.

Accounts use a name, email, and password. New accounts confirm their email with a link before they can sign in; opening the link signs that device in. Changing the email asks for a new confirmation. The email is also used for password resets. When email delivery is not configured (for example, locally), new accounts are confirmed straight away.

### Optional Services

| Service | Environment variables | Purpose |
|---|---|---|
| Email | `RESEND_API_KEY`, `EMAIL_FROM` | Deliver confirmation and password-reset emails through [Resend](https://resend.com) |
| AI feedback and stories | `OPENAI_API_KEY`, optional `OPENAI_MODEL` | Feedback on learner-written sentences, and short stories that use a learner's words |
| Daily reminders | `CRON_SECRET` (plus email) | Lets a daily job call `POST /api/cron/reminders` with `Authorization: Bearer <CRON_SECRET>`. While awake, the server also checks hourly from 13:00 UTC |

The default AI model is `gpt-4.1-mini`. Before sending a request, the interface asks permission to share the word, definition, and sentence with OpenAI. Feedback can be incorrect and should be reviewed. Configure an API spending limit before enabling this publicly.

## Testing

Run the automated test suite:

```bash
npm test
```

Run the project's syntax checks:

```bash
npm run check
```

## Deployment

The repository includes a `render.yaml` Blueprint for a Node.js web service.

1. Connect the repository to Render using the Blueprint.
2. Provision a separate MySQL database.
3. Set `APP_ORIGIN` to the deployed HTTPS origin.
4. Add `DATABASE_URL` and the provider's `DATABASE_CA` certificate when required.
5. Confirm that `PASSWORD_PEPPER` has been generated by the Blueprint.
6. Configure any optional email or AI services you want to enable.

Wordloom creates its MySQL tables on first connection. Without database credentials, the deployment runs in guest mode and account sign-in is unavailable.

For hosting limitations, see [Render's free-instance documentation](https://render.com/docs/free) and, if using Aiven, [Aiven's free MySQL documentation](https://aiven.io/docs/products/mysql/concepts/mysql-free-tier).

## Security and Privacy

- Passwords use salted PBKDF2-SHA-256 verifiers protected by a private server secret.
- Sessions expire after 14 days and use `Secure`, `HttpOnly`, and `SameSite=Lax` cookies.
- Session and recovery tokens are stored as hashes; reset links expire after 30 minutes and are single-use.
- Write requests require the same origin and are rate-limited.
- Account collections support up to 5,000 words and 20,000 reviews per user, with a 2 MB request limit.

## Data and Sources

Word definitions come from the Free Dictionary API. Topic suggestions use Datamuse. Word lookups send the requested words to the relevant service.

Browser speech synthesis may use device or browser voice services. AI feedback is optional and requires separate server configuration and user consent.

## Troubleshooting

**Account sign-in is unavailable**

Check `DATABASE_URL`, `APP_ORIGIN`, and `PASSWORD_PEPPER`. Confirm that the database is reachable and that its CA certificate is configured when required.

**Password-reset delivery is unavailable**

Set `RESEND_API_KEY` and `EMAIL_FROM`. The forgot password link appears once both are set.

**Guest words are missing on another device**

Guest words stay in the browser they were added in. Sign in on that browser first so they move into your account.

**Changes have not synced**

Keep the page open while offline updates retry. If a conflict appears, choose the version you want to retain.

## License

MIT, see [LICENSE](LICENSE).

---

[GitHub](https://github.com/lorris02) • [Portfolio](https://jonathanilori.com/) • [Email](mailto:ilorijonathan947@gmail.com)
