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
   SphragisAI) και `supabase/migrate-003-invitations.sql` (προσκλήσεις). Για τις
   ειδοποιήσεις, `supabase/migrate-004-notify.sql` (δείτε πιο κάτω).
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

## Ειδοποιήσεις με email (Edge Function `portal-notify`)

Όταν ο πελάτης γράφει μήνυμα, ανοίγει αίτημα, σχολιάζει σε task ή ανεβάζει
αρχείο, έρχεται email στο maria@sphragisai.com με το κείμενο και σύνδεσμο στο
σημείο. Όταν γράφετε εσείς (ή το Claude μέσω του connector) μη εσωτερικό
μήνυμα, σχόλιο σε task που βλέπει ο πελάτης, ή ανεβάζετε αρχείο, κάθε μέλος
του έργου παίρνει δικό του email. Οι εσωτερικές σημειώσεις δε στέλνουν email.

1. Supabase → Edge Functions → Deploy a new function → Via Editor, όνομα
   `portal-notify`, επικόλληση του `supabase/functions/portal-notify/index.ts`.
   Κλείστε το «Verify JWT»: την καλεί η βάση, χωρίς χρήστη. Η function διαβάζει
   μόνη της τη γραμμή και στέλνει μόνο για πραγματικό, πρόσφατο μήνυμα πελάτη,
   μία φορά. Χρησιμοποιεί το ίδιο `RESEND_API_KEY` με την `portal-invite`.
   Προαιρετικά secrets: `NOTIFY_TO` (άλλη διεύθυνση ή πολλές με κόμμα).
2. SQL Editor: τρέξτε `supabase/migrate-004-notify.sql` (ενεργοποιεί το pg_net
   και βάζει τους triggers). Τρέχει με ασφάλεια και δεύτερη φορά.
3. Δοκιμή: γράψτε ως πελάτης (π.χ. ο δοκιμαστικός λογαριασμός) σε ένα έργο.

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

- Ώρες ανά πελάτη προς τιμολόγηση (εξαγωγή CSV υπάρχει ήδη).
