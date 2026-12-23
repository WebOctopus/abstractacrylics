# Admin area

The shop admin lives at `/admin` (e.g. https://abstractacrylics.co.uk/admin).

## Pages

| Page | What it does |
|---|---|
| `/admin` | Dashboard: counts of artworks, drafts, originals for sale, paid orders to pack |
| `/admin/artworks` | Spreadsheet-style list. Edit title, categories, shop status, original status and price, prints, featured and order straight in the table, then **Save changes** (or Enter). Tick rows (shift-click for a range, or the header box for all) and use **Bulk actions**: publish, move to draft, feature, prints on/off, offer all print sizes, original for sale / not for sale / sold, set price, add to / remove from category, delete. Filter by status, category, original, featured, no price; sort by title, status, price or order |
| `/admin/categories` | Painting categories (name, web address, description, order, shown on shop). Paintings can be in several. Active categories with published paintings appear as filters on `/shop` and as pills on the home page, between For Sale and Featured |
| `/admin/artworks/new` | Add an artwork (then add photos and print options on its page) |
| `/admin/artworks/<id>` | Edit details, categories, original price and status, upload/reorder/remove photos, choose print sizes and per-artwork price overrides, delete |
| `/admin/print-sizes` | Print sizes with default prices; untick Active to stop offering a size |
| `/admin/shipping` | Shipping rates per region (UK / Europe / world) and type (original / print): first item, each extra item, packaging, delivery days |
| `/admin/orders` | Orders list and detail: status, tracking number, private notes, needs-review flag |

## How access works

- Sign in with a Supabase Auth email and password.
- Only users with `app_metadata.role = 'admin'` get in. `app_metadata` can only be set
  server-side, so a customer can't make themselves an admin.
- Every page checks the role, but the real protection is Row Level Security in the database:
  all admin reads and writes run as the signed-in user, and the policies only allow admins.
  The admin never uses the service role key.
- Photos upload straight from the browser to the public `artwork-images` bucket under
  `artworks/<artwork_id>/`. Large photos are resized to 2400px on the longest side first.

## Creating the admin login (one-off, in the Supabase dashboard)

1. **Authentication → Users → Add user → Create new user.** Enter your email and a strong
   password, tick **Auto Confirm User**.
2. **SQL editor**, run (with your email):

   ```sql
   update auth.users
   set raw_app_meta_data = raw_app_meta_data || '{"role":"admin"}'::jsonb
   where email = 'you@example.com';
   ```

Then sign in at `/admin/login`. If you were already signed in, sign out and in again so the
new role is picked up.
