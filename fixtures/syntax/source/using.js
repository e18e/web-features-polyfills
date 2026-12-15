export function read(file) {
  using handle = file.open();
  return handle.read();
}
