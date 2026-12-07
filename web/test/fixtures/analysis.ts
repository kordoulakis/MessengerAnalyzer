import type { Message } from "../../src/model";

function ms(year: number, month: number, day: number, hour = 12, minute = 0): number {
  return Date.UTC(year, month - 1, day, hour, minute);
}

/** `conversation.messages` of tests/conftest.py (oldest first, UTC), as `tests/test_analysis.py`'s `m`. */
export const M: Message[] = [
  { ts: ms(2020, 1, 1, 10, 0), sender: "Ana", text: "one two three four", kind: "text" },
  { ts: ms(2020, 1, 1, 10, 1), sender: "Βασίλης", text: "Γειά!", kind: "text" },
  { ts: ms(2020, 1, 1, 10, 2), sender: "Βασίλης", text: "hello hello", kind: "text" },
  { ts: ms(2020, 1, 3, 9, 0), sender: "Ana", text: "Hello, world.", kind: "text" },
  { ts: ms(2020, 2, 1, 8, 0), sender: "Ana", text: "a b", kind: "text" },
  { ts: ms(2020, 2, 1, 8, 5), sender: "Βασίλης", text: null, kind: "photo" },
  { ts: ms(2020, 2, 1, 8, 6), sender: "Βασίλης", text: "The video chat ended.", kind: "call" },
  { ts: ms(2020, 2, 2, 8, 0), sender: "Cam", text: null, kind: "photo" },
];
