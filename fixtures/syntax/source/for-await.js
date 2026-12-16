export async function print(stream) {
  for await (const chunk of stream) console.log(chunk);
}
