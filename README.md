# Internship Tracker

A full stack web app for tracking internship applications from wishlist to offer. People create an account, add the roles they are applying to, and move each one through the stages as they hear back.

![Dashboard showing the pipeline bar and a list of applications](docs/dashboard.png)

## Features

- Sign up and log in; each person sees only their own applications
- Add, edit, delete and search applications, and change a stage from a dropdown
- A pipeline bar that shows how many applications sit in each stage, and filters the list when clicked
- Input validation on the server with clear error messages in the UI
- Works on phone-size screens and with a keyboard

## Tech stack

| Layer    | Choice                                                        |
| -------- | ------------------------------------------------------------- |
| Frontend | Plain JavaScript (ES modules), HTML and CSS, no build step    |
| Backend  | Node.js `http` module with a small router, REST + JSON        |
| Database | SQLite, through the driver built into Node 22 (`node:sqlite`) |
| Auth     | scrypt password hashing and HMAC-signed tokens (`node:crypto`) |
| Tests    | Node's built-in test runner (`node:test`)                     |

There are no npm dependencies, so setup is `git clone` and `npm start`. The goal was to keep every layer small enough to read in one sitting. See [Where to take it next](#where-to-take-it-next) for the usual production stack (Express, React, Postgres) and how this code maps onto it.

## Getting started

You need **Node 22.13 or newer** (for the built-in SQLite driver).

```bash
git clone https://github.com/<your-username>/internship-tracker.git
cd internship-tracker
npm run seed    # optional: demo account with sample data
npm start
```

Open http://localhost:3000. The demo login is `demo@example.com` / `password123`.

| Command        | What it does                                   |
| -------------- | ---------------------------------------------- |
| `npm start`    | Runs the server                                |
| `npm run dev`  | Runs the server and restarts when files change |
| `npm test`     | Runs the API tests                             |
| `npm run seed` | Creates the demo account and sample data       |

### Environment variables

| Variable     | Default                | Purpose                                                  |
| ------------ | ---------------------- | -------------------------------------------------------- |
| `PORT`       | `3000`                 | Port to listen on                                        |
| `DB_FILE`    | `data/tracker.db`      | SQLite file location                                     |
| `JWT_SECRET` | insecure dev value     | Secret used to sign login tokens. **Required when `NODE_ENV=production`** |

## How it works

```
Browser (public/)  --JSON over HTTP-->  Server (src/)  --SQL-->  SQLite (data/tracker.db)
```

1. **Sign up or log in.** The server hashes the password with scrypt and a random salt. It replies with a signed token that holds the user id and an expiry time.
2. **Every later request** sends `Authorization: Bearer <token>`. The server checks the signature, loads the user, and rejects the request with `401` if anything is wrong.
3. **Every query on applications filters by `user_id`**, so one person can never read or change another person's rows. A test covers this.
4. **The frontend** keeps the token in `localStorage`, fetches data from the API, and redraws the page. It builds the page with `textContent` and DOM nodes instead of HTML strings, so user text can't inject markup.

## API

All routes except register and login need the `Authorization` header. Errors come back as `{ "error": "message" }`.

| Method | Path                    | Body                                              | Result                      |
| ------ | ----------------------- | ------------------------------------------------- | --------------------------- |
| POST   | `/api/auth/register`    | `{ email, password }`                             | `201` `{ token, user }`     |
| POST   | `/api/auth/login`       | `{ email, password }`                             | `{ token, user }`           |
| GET    | `/api/auth/me`          |                                                   | `{ user }`                  |
| GET    | `/api/applications`     | query: `status`, `q` (search company or role)     | Array of applications       |
| POST   | `/api/applications`     | `company`, `role` plus optional fields below      | `201` the new application   |
| GET    | `/api/applications/:id` |                                                   | One application             |
| PATCH  | `/api/applications/:id` | Any of the fields below                           | The updated application     |
| DELETE | `/api/applications/:id` |                                                   | `204`                       |
| GET    | `/api/stats`            |                                                   | `{ total, counts }`         |

Application fields: `company`, `role`, `status` (`wishlist`, `applied`, `interview`, `offer` or `rejected`), `location`, `url` (must be http or https), `notes`, `applied_on` (`YYYY-MM-DD`).

Try it from the terminal:

```bash
TOKEN=$(curl -s localhost:3000/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"demo@example.com","password":"password123"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')

curl -s localhost:3000/api/applications?status=applied -H "Authorization: Bearer $TOKEN"
```

## Project structure

```
internship-tracker/
  src/
    server.js              entry point: config, start, shutdown
    app.js                 router, login check, static files
    db.js                  schema and database connection
    auth.js                password hashing and signed tokens
    validate.js            input validation
    http.js                error class and JSON helpers
    routes/
      auth.js              register, login, me
      applications.js      CRUD, search and stats
  public/
    index.html             page shell and the add/edit dialog
    style.css              styles
    js/api.js              fetch wrapper that adds the token
    js/main.js             screens and event handling
  test/api.test.js         13 API tests
  scripts/seed.js          demo data
  .github/workflows/ci.yml runs the tests on every push
```

## Design decisions

- **Passwords are hashed with scrypt and a per-user salt**, and compared in constant time. Plain passwords are never stored or logged.
- **Login errors are identical** for an unknown email and a wrong password, so the API doesn't reveal which emails have accounts.
- **SQL uses placeholders everywhere.** Column names in `PATCH` come from a fixed whitelist in `validate.js`, never from the request.
- **Validation lives on the server.** The browser's checks are a convenience; the server decides what is accepted.
- **Search escapes `%` and `_`** so they are matched literally.
- **A Content-Security-Policy header** limits the page to its own scripts and styles.

## Known limitations

- Tokens last seven days and can't be revoked before they expire
- No rate limiting on login attempts
- No email verification or password reset
- Tokens live in `localStorage`, which any script on the page can read; an `HttpOnly` cookie is safer
- `node:sqlite` is still marked experimental in Node 22, so its API may change

## Where to take it next

Good extensions, roughly in order of how much they would teach you:

1. Add rate limiting to `/api/auth/login`
2. Add a `reminders` table and a "follow up on" date for each application
3. Add pagination to `GET /api/applications`
4. Move to **Express**: each object in `src/routes/` maps to `app.get(...)`, `app.post(...)` and so on, and `authenticate` becomes middleware
5. Move the frontend to **React** (for example with Vite): `renderApplication` becomes a component and `state` becomes `useState`
6. Move from SQLite to **PostgreSQL**
7. Deploy it (Render, Railway or Fly.io) and put the link at the top of this README

Add a `LICENSE` file before publishing if you want others to reuse the code.
