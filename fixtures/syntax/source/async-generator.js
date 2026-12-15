export async function* pages(url) {
  while (url) {
    const page = await load(url);
    yield page;
    url = page.next;
  }
}
