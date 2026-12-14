DUNGEONS OF DRAKMEIR - GAME SPRITES

This folder is what the game uses. Everything else in the Sprites folder is source material.

FOLDERS
  monsters\   one image per monster       (troll.png, goblin-slinger.png)
  heroes\     the player                  (player.png)
  items\      things on the floor         (empty so far)
  terrain\    floor, walls, water, props  (floor_01.png, floor_02.png ... are variants)
  _library\   every sprite cut out of your old sheets, named sheet_a/b/c/d.
              The game ignores this folder. Move an image out of here and rename it
              to use it.

NAMES ARE THE LABELS
  An image's file name says what it draws. Rename a file and it draws something else.
  Use the game's own names (lowercase, dashes): crocodile.png, goblin-torchbearer.png.
  Several pictures for one thing: add _01, _02 ... and the game picks one per tile.

ASSIGN.TXT (optional)
  To keep your own name on an image and still use it for a game thing, add a line:
      crocodile = white-croc
  That makes the Crocodile use white-croc.png. Lines starting with # are notes.

ART RULES (the packing tool checks these and tells you what's wrong)
  - PNG with a transparent background (terrain tiles may be solid).
  - Square. 128x128 for monsters and heroes is ideal; the game shrinks them to 64.
  - Feet near the bottom of the square, centered.

When you change anything here, tell Claude "sprites updated".
