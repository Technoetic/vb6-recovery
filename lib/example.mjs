// A deliberately non-runnable fixture for the parser. No entry point, import
// directory, loader flags, runtime or real compiled project is required.
export function example(mode = 'pcode', title = 'ReviewDemo') {
  const data = Buffer.alloc(0x1400);
  const word = (i, n) => data.writeUInt16LE(n, i);
  const dword = (i, n) => data.writeUInt32LE(n, i);
  const ptr = (i, n) => dword(i, 0x400000 + n);
  const text = (i, s) => data.write(s, i, 'latin1');
  text(0, 'MZ');
  dword(60, 0x80);
  text(0x80, 'PE');
  word(0x84, 0x14c);
  word(0x86, 1);
  word(0x94, 224);
  word(0x98, 0x10b);
  ptr(0x98 + 28, 0);
  dword(0x98 + 56, data.length);
  const section = 0x98 + 224;
  text(section, '.sample');
  for (const off of [8, 16]) dword(section + off, data.length - 512);
  for (const off of [12, 20]) dword(section + off, 512);
  dword(section + 36, 0x40000040);
  const h = 0x200, info = 0x300, table = 0x600, descriptor = 0x680, object = 0x700;
  text(h, 'VB5!');
  dword(h + 0x24, 1042);
  ptr(h + 0x30, info);
  dword(h + 0x64, 0x80);
  text(h + 0x80, title.slice(0, 64));
  dword(info, 500);
  ptr(info + 4, table);
  word(table + 0x2a, 1);
  word(table + 0x2c, 1);
  ptr(table + 0x30, descriptor);
  ptr(descriptor, object);
  ptr(descriptor + 0x18, 0x800);
  dword(descriptor + 0x1c, 1);
  ptr(descriptor + 0x20, 0x810);
  text(0x800, 'Calculator');
  ptr(0x810, 0x820);
  text(0x820, 'Quantity');
  if (mode === 'pcode') {
    // Local Integer assignment followed by the procedure terminator.
    word(object + 0x20, 1);
    ptr(object + 0x24, 0x870);
    ptr(0x870, 0x980);
    const record = [243, 42, 0, 112, 0xec, 0xff, 20];
    data.set(record, 0x980 - record.length);
    ptr(0x980, object);
    word(0x986, 32);
    word(0x988, record.length);
  } else if (mode === 'native') {
    // Isolated method descriptor and no executable section. The code tests a
    // register and returns: too little for a statement, so the body is flagged.
    ptr(info + 0x20, 0x900);
    ptr(info + 0x0c, 0x980);
    ptr(info + 0x10, 0x983);
    dword(descriptor + 0x28, 2);
    word(object + 0x38 + 0x28, 1);
    ptr(object + 0x38 + 0x30, 0x870);
    ptr(0x870, 0x900);
    data[0x900] = 0xe9;
    dword(0x901, 0x980 - 0x905);
    data.set([0x85, 0xc0, 0xc3], 0x980);
  } else throw new Error('Invalid example variant');
  return data;
}
