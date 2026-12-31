# Offline password blocklist

`compromised-passwords.json` is derived from the first million entries of
[SecLists' xato-net-10-million-passwords-1000000.txt](https://github.com/danielmiessler/SecLists/blob/f79c915b715cd42f08358999605e04fa0874dfe3/Passwords/Common-Credentials/xato-net-10-million-passwords-1000000.txt).
The source is [Mark Burnett's ten-million-passwords release](https://medium.com/xato-security/today-i-am-releasing-ten-million-passwords-b6278bbe7495);
its author states that the dataset was released to the public domain. The list
is a historical snapshot and does not cover every compromised or common password.

The pinned source file's SHA-256 is
`424a3e03a17df0a2bc2b3ca749d81b04e79d59cb7aeec8876a5a3f308d0caf51`.
The JSON retains entries of at least 12 Unicode code points and at most 72
UTF-8 bytes; shorter and longer entries cannot pass the current policy. Eleven
entries implicated in secret-scanner findings were omitted, and one retained
entry was moved to avoid an erroneous match across adjacent entries.
To update it, review the source and its licensing, pin a new source revision,
verify the download, apply those same filters, and serialize the resulting
unique strings as a JSON array. Run the secret scanner and remove any flagged
entries before committing. Update this notice, the expected entry count in
`professionalSchemas.ts`, and the blocklist tests.

SecLists is distributed under the MIT license:

Copyright (c) 2018 Daniel Miessler

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
