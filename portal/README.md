# SphragisAI · Πύλη πελατών

Έργα, tasks, ένα κανάλι συζήτησης ανά έργο (με αιτήματα/tickets), αρχεία και
καταγραφή χρόνου. Ο πελάτης μπαίνει με σύνδεσμο στο email του και βλέπει μόνο
τα έργα όπου τον έχετε προσθέσει.

Διεύθυνση μετά το merge: `https://sphragisai.com/portal/`

## Δοκιμαστική λειτουργία

Όσο το `config.js` είναι κενό, η πύλη τρέχει με συνθετικά δεδομένα που
μένουν μόνο στον browser. Η κίτρινη μπάρα επάνω αλλάζει την προβολή
SphragisAI / Πελάτης.

## Ενεργοποίηση με Supabase (μία φορά, ~15 λεπτά)

1. Λογαριασμός και νέο project στο supabase.com (το δωρεάν πλάνο αρκεί).
   Περιοχή: Frankfurt (eu-central-1), για δεδομένα στην ΕΕ.
2. SQL Editor: τρέξτε `supabase/schema.sql` και μετά `supabase/storage.sql`.
   Βάση που στήθηκε πριν από τις 16/12/2026 18:00: τρέξτε μία φορά, με τη σειρά,
   `supabase/migrate-002-rates.sql` (η χρέωση ανά ώρα σε πίνακα που βλέπει μόνο η
   SphragisAI) και `supabase/migrate-003-invitations.sql` (προσκλήσεις).
3. Στο ίδιο SQL Editor, δηλώστε τον εαυτό σας ως διαχειρίστρια:
   `insert into public.staff(email) values ('maria@sphragisai.com');`
4. Authentication → URL Configuration: Site URL `https://sphragisai.com/portal/`
   και στα Redirect URLs το ίδιο.
5. Authentication → Emails: προαιρετικά δικός σας SMTP (π.χ. το mail του
   sphragisai.com), για να έρχονται τα emails σύνδεσης από εσάς και χωρίς
   το όριο του δωρεάν SMTP.
6. Project Settings → API: αντιγράψτε Project URL και anon public key στο
   `config.js`. Το anon key είναι δημόσιο εκ σχεδιασμού· την πρόσβαση την
   ελέγχει η βάση (row level security).

## Προσκλήσεις πελατών (Edge Function `portal-invite`)

Από «Ρυθμίσεις & πρόσβαση» στέλνετε πρόσκληση με δικό σας κείμενο. Ο πελάτης
λαμβάνει email από το noreply@sphragisai.com, ανοίγει τη σελίδα της πρόσκλησης,
πατά «Αποδοχή» και μπαίνει χωρίς κωδικό. Πρόσβαση παίρνει μόνο με την αποδοχή.

1. Resend → API Keys → Create: δικαίωμα «Sending access», domain sphragisai.com.
2. Supabase → Edge Functions → Secrets: `RESEND_API_KEY` = το κλειδί.
3. Supabase → Edge Functions → Deploy a new function → Via Editor, όνομα
   `portal-invite`, επικόλληση του `supabase/functions/portal-invite/index.ts`.
   Στις ρυθμίσεις της function κλείστε το «Verify JWT» (Enforce JWT verification):
   το publishable key δεν είναι JWT, και η function ελέγχει μόνη της ποιος καλεί.
   Εναλλακτικά: `supabase functions deploy portal-invite --no-verify-jwt`.
4. Δοκιμή: πρόσκληση σε ένα δεύτερο δικό σας email, αποδοχή από ιδιωτικό παράθυρο.

## Ποιος βλέπει τι (ελέγχεται στη βάση, όχι στον browser)

| | SphragisAI | Πελάτης του έργου | Οποιοσδήποτε άλλος |
|---|---|---|---|
| Έργα | όλα | μόνο όσα έχει προστεθεί | τίποτα |
| Tasks | όλα | μόνο «Βλέπει ο πελάτης» | τίποτα |
| Συζήτηση | όλη | χωρίς εσωτερικές σημειώσεις | τίποτα |
| Αρχεία | όλα | του έργου του (ανέβασμα και λήψη) | τίποτα |
| Χρόνος | όλος | τίποτα | τίποτα |
| Αλλαγές σε έργα, tasks, μέλη | ναι | όχι | όχι |

Έλεγχος: `supabase/rls-test.sql` (τρέχει σε τοπική Postgres με
`supabase/test-auth-stub.sql`).

## Επόμενα βήματα

- Email ειδοποίηση όταν ο πελάτης γράφει ή ανοίγει αίτημα (Supabase Database
  Webhook προς Edge Function ή Cloudflare Worker).
- Ώρες ανά πελάτη προς τιμολόγηση (εξαγωγή CSV υπάρχει ήδη).
