/**
 * A food name seeded from the search box, as it should first appear in the Food field.
 * Phone searches are usually typed in lower case ("milo kosong"), and the seeded name
 * becomes the saved private food's name in My foods and Quick add (#112). So all-lower-case
 * text gets a capital first letter ("Milo kosong"); anything the person typed with a capital
 * anywhere ("teh C", "KFC wings") is kept exactly as typed.
 */
export function seededFoodName(searchText: string): string {
  const name = searchText.trim();
  if (!name || name !== name.toLocaleLowerCase()) return name;
  const first = name.charAt(0);
  return first.toLocaleUpperCase() + name.slice(1);
}
