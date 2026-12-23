# Admin area

The shop admin lives at `/admin` (e.g. https://abstractacrylics.co.uk/admin).

## Pages

| Page | What it does |
|---|---|
| `/admin` | Dashboard: counts of artworks, drafts, originals for sale, paid orders to pack |
| `/admin/artworks` | Spreadsheet-style list. Edit title, categories, shop status, original status and price, size (width × height × depth cm), prints, featured and order straight in the table, then **Save changes** (or Enter). Tick rows (shift-click for a range, or the header box for all) and use **Bulk actions**: publish, move to draft, feature, prints on/off, offer all print sizes, original for sale / not for sale / sold, set price, set size, add to / remove from category, delete. Filter dropdowns apply as soon as you pick (status, category, original, featured, no price, no size); sort by title, status, price or order |
| `/admin/sets` | Sets of two or more matching paintings at one price. Choose the paintings (or tick them in the artworks list and use **Bulk actions → Make a set**), put them in hanging order, set the price and tick **Show in the shop**. The list says why a set isn't for sale, e.g. "Teal Vortex has sold" |
| `/admin/categories` | Painting categories (name, web address, description, order, shown on shop). Paintings can be in several. Every active category appears as a filter on `/shop`, even while it is empty. On the home page, categories with published paintings appear as pills between For Sale and Featured. A category with "set" in its name also lists every set for sale, and replaces the shop's own Sets filter |
| `/admin/artworks/new` | Add an artwork (then add photos and print options on its page) |
| `/admin/artworks/<id>` | Edit details, categories, original price and status, upload/reorder/remove photos, choose print sizes and per-artwork price overrides, delete |
| `/admin/print-sizes` | Print sizes with default prices; untick Active to stop offering a size |
| `/admin/shipping` | Shipping rates per region (UK / Europe / world) and type (original / print): first item, each extra item, packaging, delivery days |
| `/admin/orders` | Orders list and detail: status, tracking number, private notes, needs-review flag |

## What the product page shows

The painting page (`/shop/<web address>`) is built from the artwork's details:

- **Size:** fill in width and height in cm. The page adds inches and the shape (portrait, landscape or
  square). Until then it says "Ask me for the exact size".
- **See it in your home:** shows the painting to scale in a living room, bedroom, kitchen and dining
  area, with a wall colour picker. It needs a width and height, and a straight-on photo cropped to
  the painting's edges, which must be the **first** photo. Press **Crop** on the photo to make one (see
  Photos below). A first photo that isn't the shape of the painting is never used. The paintings
  imported from Facebook then fall back to the crops listed in `src/data/flat-photos.ts`; others have no
  room view. Orange Flowers I and II only have photos that cut off the bottom, so the room view fills
  that part in and says so, until a full photo, cropped to the painting, is made the first photo. Depth is never needed; each painting's admin
  page says whether the room view is showing, and why not. The room
  pictures are made by `scripts/rooms/render.py`.
- **Paintings on paper:** in any category with "paper" in its name, depth is hidden in the shop and the
  admin, and the default medium "Acrylic on canvas" shows as "Acrylic on paper".
- **Description:** plain text. Blank line = new paragraph. Lines starting `- ` become the
  "Why you'll love it" list (hidden once sold). `Colours:` and `Style:` lines go in the details table.
- A painting with no saved description shows starter wording from `src/data/starter-copy.ts`.
  Anything saved in the admin replaces it.
- **Delivery price** comes from the UK rate for originals in `/admin/shipping`.

## Photos

- Every photo has a **Crop** button, and the same window opens for each new photo before it uploads. Drag
  the four corners onto the corners of the painting; a photo taken at an angle is straightened.
- "Match the painting's shape" makes the crop exactly the shape of the saved width and height. It ticks
  itself when the area is within 15% of that shape. Ticking it for a photo that cuts off part of the
  painting would stretch the picture, and the window says so.
- The original is always kept: **Crop** starts from it again, and **Undo crop** goes back to it. A crop is
  a new file at `artworks/<artwork_id>/crops/<original>/<width>x<height>-<random id>.jpg`, so the path says
  what it was made from and its shape (`src/lib/crop.ts`). Nothing extra is stored in the database.
  Removing a photo removes the crop and its original.

## Sets

- Each painting in a set stays on sale on its own. A set shows in the shop only while **every** painting
  in it is published and for sale, so it leaves the shop by itself when one sells or is being paid for.
  Links to it then go to a painting that is still available. Nothing needs changing in the admin.
- Selling a set marks all its paintings as sold. The order lists each painting, with the set price shared
  between them in proportion to their own prices.
- Delivery is charged as that many originals (first item + each extra item).
- "See them in your home" hangs the paintings side by side, 8 cm apart. Every painting needs a size and a
  straight-on photo, as above. The set's admin page says what is missing.
- A painting that is in a set can't be deleted until it is taken out of the set.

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
