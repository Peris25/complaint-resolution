# Complaint Resolution Tracker

A Render-ready complaint resolution tracker with a Node.js backend, Postgres database, and a browser frontend for logging complaints, tracking status updates, and checking a 1-hour SLA.

## What is included

- `public/index.html` - frontend UI
- `server.js` - Express backend
- `db.js` - Postgres connection
- `schema.sql` - database tables
- `render.yaml` - Render Blueprint deployment file
- `.env.example` - local environment variables example

## Features

- Log complaints
- Update complaint status
- Maintain an update history
- Calculate live resolution time
- Show whether each complaint is within or outside the 1-hour SLA
- Export current view to CSV

## Local setup

1. Create a Postgres database.
2. Run the SQL in `schema.sql`.
3. Copy `.env.example` to `.env` and set `DATABASE_URL`.
4. Install dependencies:

   ```bash
   npm install
   ```

5. Start the app:

   ```bash
   npm start
   ```

6. Open `http://localhost:3000`

## Deploy on Render

### Option 1: Blueprint

1. Push this folder to GitHub.
2. In Render, choose **New > Blueprint**.
3. Select the repo.
4. Render will create:
   - a Node web service
   - a Postgres database
5. After the database is created, open the database in Render and run the SQL from `schema.sql`.

### Option 2: Manual setup

1. Create a new **Postgres** instance on Render.
2. Create a new **Web Service** from this project.
3. Set the environment variable:
   - `DATABASE_URL` = the internal or external connection string from Render Postgres
4. Deploy.
5. Run `schema.sql` against the database.

## API endpoints

- `GET /api/health`
- `GET /api/complaints`
- `GET /api/complaints/:id`
- `POST /api/complaints`
- `POST /api/complaints/:id/updates`

## Example complaint payload

```json
{
  "customer_name": "Jane Doe",
  "contact": "jane@example.com",
  "insurer": "Example Insurance",
  "assigned_officer": "Alex",
  "registration_number": "KCA 123A",
  "make": "Toyota",
  "model": "Corolla 2019",
  "complaint_at": "2026-04-15T09:00:00.000Z",
  "category": "Claims delay",
  "priority": "High",
  "status": "Open",
  "description": "Customer says the claim is delayed.",
  "initial_note": "Logged from front desk"
}
```
