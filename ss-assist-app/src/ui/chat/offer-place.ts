import { createContext } from "react";

// True for a message box that shows the offer of the chat, such as "Send again", because the page does not show the conversation.
// Else the offer stands in the conversation, below the text of the problem (slice 19 Task 21).
export const OfferInBoxContext = createContext(false);
