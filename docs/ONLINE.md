# Racing friends online

The site is static files, so there is no server of ours. The browsers connect to each other with WebRTC.

## How it is put together

- **Introduction.** [PeerJS](https://peerjs.com) 1.5.5 is loaded from jsDelivr, with a fixed version and an integrity hash, only when somebody opens a room or a room link. Its public service passes the first messages that let two browsers find each other. If they cannot connect directly, PeerJS's default relay servers are tried.
- **Star.** One player makes the room and is the host. Guests connect to the host only, and the host passes car states on. Two to six people, at most eight cars with computer drivers.
- **Room code.** 12 characters from 32, chosen by `crypto.getRandomValues`: 60 random bits. The invite link is the page address plus `#room=CODE`. The part after `#` is not sent to the web server.
- **Two channels.** Control messages (JSON text) are reliable and in order. Car states use a second data channel without order or resending, because PeerJS's own "unreliable" mode still resends. A late state is worse than none.

`js/net.js` keeps the logic apart from the connection. `makeHost` and `makeGuest` get a link object and a clock, and `makeSeat` keeps a player in the room while the host changes, so `tests/net.test.cjs` runs them with a pretend network.

## A race

1. Guests say hello with the protocol version, a name and a colour. Another version is refused.
2. The host chooses the race, laps and computer drivers. Guests press "I am ready". The host starts with everybody who is ready.
3. `load` carries the event, laps, seed and starting grid. Every computer builds the same grid from it.
4. When all have loaded, or after 60 s, the host sends `go` with a time on its own clock. Guests know that clock from pings: they trust the quickest answers most and correct in steps too small to see.
5. Each computer drives its own car with the normal physics and sends its state 30 times a second. The host also drives the computer rivals.
6. A finished car reports its time. The host checks it, orders the table by time and sends the same table to everybody. That table is the result.
7. The race closes when all people are home, 120 s after the first friend finished (200 s on the circuit), 180 s after the first computer rival finished (300 s on the circuit; never less than that rival's own time), or when the host ends it. Computer drivers still out get an estimated time, marked "about".

## Other people's cars

States carry race time. A remote car is read a little in the past, between two states, which hides jitter and loss. It is then moved forward to the present along its arc and over the terrain, which every computer knows. So all players see all cars at about the same place at the same time, not one delay behind. It is moved forward by 0.5 s at most. Differences fade in within about 0.1 s.

When cars touch, each computer moves only its own car. A car with nobody at the wheel, or without news for 1.2 s, is drawn but not solid.

## When things go wrong

| What | Then |
|---|---|
| Menu open or tab hidden | The race goes on. The car rolls to a stop and shows as away. A worker timer keeps a hidden tab in step, because browsers stop animation frames there |
| Computer slept | It rejoins the present, its car stands where it was |
| Guest leaves or is silent for 15 s | Its car goes, the others race on, the table says "left the race" |
| Host leaves or dies | The next player takes over, see below. If only one is left, they finish alone |
| Somebody opens the link during a race | They wait in the room and join the next race |
| The page may not connect (sandboxed frame) | A message with the public address of the game |

## When the host goes

Everybody has the same list of players, in the order they joined, with each one's address at the introduction service. So all know who is next, without a vote: people in the running race first, then people who wait, then people who were already cut off.

1. A host that leaves says so. A host that dies is missed after 4 s in a race, 7 s in the room, 20 s while a race loads. In the silent case everybody calls the old host once more for 3 s, so a short break of the connection changes nothing.
2. The next in line becomes host at once. The others call its address in the background and prove who they are by their own address, which only they can use. If the introduction service says that it is not there either, or nothing works for 15 s, the one after it takes over, and so on. A player whose connection is slower than that is on their own, finishes alone, and has to open the link again.
3. The new host keeps the race clock, seed, grid, table and player numbers. The computer rivals never stop: as soon as their news stays away, every computer drives them on by itself, and the version of the new host counts once it is heard. Finish times already in the table stay. Guests who finished meanwhile report again. Players who do not return within 40 s count as gone.
4. All the time every car is driven by its own computer, so nobody loses control.
5. The new host takes over the address in the invite link. That works at once after a normal leave. After a silent death the old address can stay taken for a while, so after 6 s the room also gets a new link and says so.

A host that slept and wakes up finds nobody, and joins the others again through the link.

## The circuit

`circuit-gp` can be chosen in the room, with 1 to 5 laps. Qualifying is not offered online.

- The start lights need no message: the wait before they go out comes from the shared seed, and "Go" is one moment on the host's clock (`Race.lead` seconds after the count starts).
- Every computer judges the cars it drives: track limits, false start, pit stops. It sends the result as `rules` (twice a second and after every new entry in `ev.rules.log`). The host passes the rows on. Everybody checks them with `ruleRow`, and `ev.rules.apply()` shows them. Who has finished and who has left comes only from the host's table.
- `finish` also carries the laps driven and the penalty seconds. When the winner is home, a slower car finishes at the end of its lap, with fewer laps. The order is laps first, then time plus penalty.
- A car that has just recovered carries the flag `free`. No car can touch it on any computer.
- After a change of host the new one has every row already. The rows include the wear of the tyres, so the computer rivals go on with the tyres they had.
- Fast cars are moved to the present with their turn and with their braking. Measured in Node at 150 ms, 30 ms jitter and 5% loss, up to 91 m/s: median error 0.09 m, 95% 0.8 m, 99% 2 m.

## Trust

Everything that arrives is treated as hostile: size and rate limits, types, ranges and finite numbers are checked before use. The host takes a car state only for the sender's own car. Too many bad messages end the connection. Names are cut to 16 characters, cleaned and always shown as text. There is no chat.

A player can still cheat with their own car, since their own computer simulates it. The host refuses finish times that the car could not reach at its own top speed (95 m/s at most). That is fine among friends and not good enough for strangers.

People in a room can learn each other's internet address, because that is how direct connections work. After a change of host that is a different person. The game says this before the first connection and asks for a click. It remembers the answer.

## Tests

`node tests/net.test.cjs` plays whole races at 150 ms delay each way, jitter and 5% loss, with cheats and drop-outs. With the word `hosts` it plays the cases above. `node tests/net.browser.cjs shots/net earth-buggy` needs the internet and Chrome: three separate browser contexts join through the real service, race with real key presses, and in the second race the host closes the tab.
