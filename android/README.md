# FlowBot Calling — Android

The calling list from the web Calling CRM, on a phone, with the one thing a
browser cannot do: after each call it reads Android's own call log and reports
whether the person actually picked up.

For an outgoing call the log records how long the two phones were connected. A
duration of zero is nobody answering; anything above it is a conversation. That
is a fact, not a measurement of how long the agent was away from a browser tab —
which is the best the web page can manage, and which a full ring-out and a brief
real call both fit.

The server then does what it already does: an unanswered call sends the WhatsApp
follow-up, or runs the bot's flow.

## Getting the APK

The built APK is attached to a GitHub release, and the web Calling CRM links
straight to it:

    https://github.com/adityachin64-del/flowbot/releases/latest/download/flowbot-calling.apk

The easiest route onto a handset is to open FlowBot on the phone's own browser,
go to **Calling CRM**, and tap **Download the Android app**.

To build it yourself you need JDK 17 and the Android SDK, then:

    cd android && gradle assembleDebug

## Installing it

This is a debug APK, so it installs by side-loading: open the file on the phone
and allow "install unknown apps" for whatever opened it.

## Pairing

The app never asks for a password. In FlowBot on a computer, open **Calling CRM
→ Pair a phone**; it shows six digits that the app trades for a session. The
code works once and expires in ten minutes.

That is deliberate: signing in with the owner's email and password would mean
handing every caller the keys to the whole workspace — the bots, the billing,
the customer data — so they can mark calls.

On first run it asks for two permissions:

- **Phone** (`CALL_PHONE`) — to place the call from the list.
- **Call logs** (`READ_CALL_LOG`) — to read how the call went.

Decline the second and the list still works, but nothing is detected
automatically and no follow-up is sent on its own.

`READ_PHONE_STATE` is deliberately not requested. It reports that a call is in
progress, but for an outgoing call Android says so the moment dialling starts,
not when the other person answers — so it cannot answer the question, and asking
for it would widen the permission request for nothing.

## Google Play

Play restricts `READ_CALL_LOG` to apps whose core purpose Google recognises as
needing it. A telecalling CRM is a use Google has approved for other apps, but
it requires a Permissions Declaration and a review, and it can be refused.

Side-loading has no such gate and is the normal route for a tool used by one
company's own staff. Decide that before planning a Play listing, not after.

## What it talks to

The same REST API as the web app — there is no app-only backend:

| Call | Purpose |
| --- | --- |
| `POST /api/auth/login` | sign in, same credentials as the web app |
| `GET /api/calling-crm/contacts` | the list |
| `POST /api/calling-crm/contacts/:id/dial` | open the attempt |
| `POST /api/calling-crm/calls/:id/outcome` | the result, with `detectedBy: "call-log"` |

`detectedBy` is how the CRM shows where an outcome came from: the phone's log,
the web page's timing, or a person tapping a button.
