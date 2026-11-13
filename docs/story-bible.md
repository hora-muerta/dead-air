# Story bible: Dead Air / La Hora Muerta

## Premise
Every night from 3:00 to 3:22 a.m. a station nobody owns goes on the air: XDAM, "the dead hour". Whoever tunes in
hears a calm host who seems to know where they are. At 3:00 the station reads a bulletin: a listener has gone
missing tonight. It gives the name and the city. The player has to get out of three places the station pulls
them into, one per frequency on the dial, before the hour ends.

The twist, told by the game and not by a cutscene: the name in the bulletin is the player's. They gave it to the
host when they switched the radio on. The missing listener is them, and the last station is where lost listeners
end up. To leave, they have to say their own name on the air.

## Tone and limits
- Late-night radio, intimate and polite. The host never shouts. Horror by suggestion and by sound placement.
- No gore, no sexual content, no real people, no real tragedies, no self-harm. Intensity knob from mild to dread.
- Ages 13 and up notice on the first screen. Script in English first, Mexican Spanish second, same intent ids.
- The player is never gendered: Spanish lines use neutral phrasing ("la última vez que se supo de ti").

## The host
A voice with no face, designed from a text description (no real person is imitated). On 88.3 and 94.7 the host is
inside the radio: band-limited, with static. On 101.1 the filter drops and the voice is placed behind the
listener's head. The same text description and seed are used for every line so the host sounds like one person.

## Personalization (optional)
- First screen: "What name should the station use?" and "Which city are you listening from?" Both optional.
- Stored only in the browser (localStorage). Never sent anywhere: not to the live guide, not to analytics.
- Used in the bulletin and in the Booth lock. The pre-generated lines never contain it.
- Without a name, the bulletin says that no name was given, and the Booth lock accepts "I am the missing one".

## Stations
| Dial | Place | Minutes | Locks (opened by listening) | Audio trick | Endings |
|---|---|---|---|---|---|
| 88.3 The Tower | Your building, floor 6, power out | 6 to 7 | Lobby keypad: two digits heard upstairs (the TV in 6B repeats "seven", door 4C knocks three times) | Fixed sources around you; the stairwell reverb; footsteps that change floors | escape (street), the elevator that lies, open 4C (dread only) |
| 94.7 The Mirror Maze | A closed fair; the carousel turns on its own | 5 to 6 | The gate asks how many bells ride the carousel; four bells orbit the center | Turning toward an opening gives a long echo; toward a mirror, a dead thud. The bells really circle you | escape (gate), step into your reflection |
| 101.1 The Booth | The station itself, on the air | 5 to 6 | Say on the air the name the host does not want to hear: yours | The host's voice leaves the radio and sits behind your head | sign off (dawn, you are home), take the host's chair |

## Lock rules (from the team proposal, rule 1 and 2)
- The engine decides if a lock opens. The answer lives in the world data, not in any prompt.
- A live model, if enabled, only maps speech to allowed intents. It never receives a lock answer.
- Every lock has a hint ladder whose last step gives the answer, so no player is ever stuck (Req 1, no dead ends).
- Typed answers are accepted the same as spoken ones.

## Order
Any station can be tuned at any time (judges have little time). The dial suggests 88.3, 94.7, 101.1. The bulletin
plays the first time the radio is switched on.
