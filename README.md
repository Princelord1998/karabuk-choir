# Site de la chorale – Chants, messes et programmes

```
frontend/   React + TypeScript (Vite)    the website: Accueil, Programme, Chants, Messes, Connexion
backend/    TypeScript (Node 22)         API, rules, login; talks to Supabase
renderer/   Python (Flask)               fills your Word template and makes the PDF preview
supabase/   schema.sql                   the database
data/       CSV export of your songs     imported once into Supabase (npm run import)
```

## 1. Supabase (once)
1. supabase.com -> New project.
2. SQL Editor -> paste `supabase/schema.sql` -> Run.
3. Authentication -> Sign In / Providers -> Email: turn OFF "Allow new users to sign up".
4. No SMTP configuration is needed. Administrators generate one-time activation codes in the admin page and share each code manually with its invitee. Codes expire after 7 days.
5. Add the first administrator in Authentication -> Users, then promote that account by running this in the SQL Editor (replace the e-mail):
   ```sql
   insert into public.app_users (id, email, role, active)
   select id, lower(email), 'admin', true
   from auth.users
   where lower(email) = lower('admin@example.com')
   on conflict (id) do update set role = 'admin', active = true;
   ```
6. Project Settings -> API: copy the Project URL, the `anon` key and the `service_role` key.

## 2. Backend settings
```powershell
cd backend
copy .env.example .env      # then fill it in: Supabase keys and ADMIN_EMAILS
npm install
npm run import              # loads data/*.csv into Supabase (add  -- ../data --wipe  to replace existing data)
npm run dev
```
`SUPABASE_KEY` (service_role) must stay in `backend/.env` only. Never put it in the frontend or in git.

## 3. Renderer and frontend
```powershell
cd renderer; pip install -r requirements.txt; pip install pywin32; python app.py
cd frontend; npm install; npm run dev        # open http://localhost:5173
```

## Who can do what
- Everyone: browse songs (search titles, melodies, lyrics), see all Masses, open and download any program.
- Editors: create and edit songs, build programs, and load a complete Mass. They activate their account with the code shared by the administrator and choose their own password.
- Managers: all editor permissions plus song deletion. They cannot delete Masses, clear program slots, or manage users.
- Administrators: register invitee e-mails and roles, share generated activation codes manually, change roles, and perform delete operations.

## Tests (no Supabase needed: they run against a built-in stand-in loaded with your CSV data)
```powershell
cd backend; npm test
```

## Architecture (backend)
`domain/` types and ports, imports nothing. `application/` use cases, imports domain only.
`infrastructure/` Supabase, Supabase Auth, Python renderer adapters. `interface/http.ts` routes.
`main.ts` is the only place that chooses adapters.

## Word template
Every Word and PDF program is generated only from `renderer/template_markers.docx`. A section without a song is omitted entirely; a section with a song but no refrain or verses keeps its title and removes only those empty parts. PDF preview conversion errors are reported rather than replaced with a different layout. See `renderer/add_markers.py` for marker syntax.
