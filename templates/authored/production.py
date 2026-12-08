import json, os
from common import lesson, template

# Production: three tracks. Audio keeps the two lessons from the approved prototype (same keys, so a church that
# adopted the first Production template doesn't get duplicates).
_v1 = json.load(open(os.path.join(os.path.dirname(__file__), '..', 'production.v1.json')))
prod_mic, prod_check = (next(d for d in _v1['documents'] if d['key'] == k) for k in ('prod_mic', 'prod_check'))
prod_mic['body']['scenario']['options'][0]['note'] = 'Exactly our procedure. Fast, quiet, no one on stage.'

booth = lesson(
    "prod_booth", "culture", "Serving from the booth",
    why="When production goes well, nobody notices it. When it doesn’t, everybody does. That’s the job: make the moment work and stay invisible.",
    heart="We serve the room and the people on stage. The best compliment is a service where nobody thought about us.",
    how=["Arrive by [call time] and run your checklist before anyone else needs you.",
         "Talk to the stage with the agreed signals or the talkback mic, never by shouting.",
         "Stay at your position for the whole service, including the message and the closing song.",
         "Keep the booth for production: no visitors, food away from the desk, phones on silent.",
         "Write problems in [the production log] before you leave, so the next team knows."],
    practice="During the message a guest wanders up to ask about the camera. The engineer smiles, points to the info desk and keeps his eyes on the stage.",
    question="Someone you know stops by the booth to chat during the sermon. What do you do?",
    options=[("Smile, say you’ll catch them after, and keep your attention on the service.", True, "Kind and clear. The service needs your eyes."),
             ("Chat quietly. The sermon doesn’t need much.", False, "That’s when mics fail. Stay on it."),
             ("Ignore them completely.", False, "A friendly word and a ‘later’ is better.")],
    reflect="What does ‘invisible’ service look like in your role?")

mix = lesson(
    "prod_mix", "operational", "Mixing for a room that sings",
    why="In worship the congregation is part of the mix. If the band is too loud, people stop singing because they can’t hear themselves.",
    heart="We mix for participation, not for a concert recording.",
    how=["Set gain first: each channel peaking around [your console’s target, e.g. -18 dBFS] on its loudest part.",
         "Build the mix from the lead vocal down: vocal clear on top, then keys and guitar, then drums and bass.",
         "Keep the overall level within [your church’s limit, e.g. 92–95 dBA slow at the mix position] and check the meter during the loudest song.",
         "Bring the leader’s vocal up when they speak between songs; bring the band down.",
         "Walk the room once during rehearsal and listen from the back corners."],
    practice="During the final chorus the room is singing loudly. The engineer pulls the band back two decibels so people can hear each other, keeping the lead vocal on top.",
    question="The meter reads well over your church’s limit during the bridge. What do you change first?",
    options=[("Pull the band group down a little and keep the lead vocal clear.", True, "Lower overall, vocal still on top. People keep singing."),
             ("Pull the master fader down hard.", False, "Big jumps are distracting. Ease the band down."),
             ("Leave it. It’s the big moment.", False, "If it’s too loud, people stop singing. Bring it in line.")],
    reflect="What does a good worship mix sound like to you from the back row?")

feedback = lesson(
    "prod_feedback", "operational", "Stopping feedback fast",
    why="Feedback is the loudest mistake in a building. A fast, practised move keeps it to a blip.",
    heart="Stay calm. Panic on the faders makes it worse.",
    how=["Know where it’s coming from before you touch anything: which open mic, which monitor.",
         "Pull that channel or monitor send down first. Fix the cause after.",
         "Mute every mic that isn’t in use: pulpit, spare handhelds, choir mics between songs.",
         "Note the frequency if your console shows it, and add it to [the production log] for the lead."],
    practice="A handheld left on the stool squeals when the worship leader walks past the wedge. The engineer mutes that channel in under a second; the song keeps going.",
    question="A loud ring starts as the pastor walks in front of the stage. What’s your first move?",
    options=[("Pull down his headset channel or the nearest monitor, whichever is feeding back.", True, "Find the source, pull it down, then fix it properly."),
             ("Grab the master and pull it all down.", False, "Everyone loses the pastor. Pull the source only."),
             ("Wait for it to stop on its own.", False, "It won’t. Act in the first second.")],
    reflect="Which mics in your room are most likely to feed back?")

presentation_follow = lesson(
    "pres_follow", "operational", "Following the worship leader on lyrics",
    why="If the words aren’t on the screen when people need them, they stop singing.",
    heart="We serve the people in the seats who don’t know the song yet.",
    how=["Load the set from [your presentation software, e.g. ProPresenter] and the Planning Center plan before rehearsal. Check every song matches the arrangement the band is playing.",
         "Advance on the last word of the line, so the next line is there when people need it.",
         "Listen for repeats and changes. If the leader repeats the chorus, go back to it, not forward.",
         "If you’re lost, put up a blank or a background, find the line, then bring the words back.",
         "Never show lyrics with a typo. Fix it in rehearsal."],
    practice="The leader goes back into the chorus unexpectedly. The operator clicks back to the chorus slide on the second word; most of the room never sees a wrong line.",
    question="You lose your place during a spontaneous moment. What do you do?",
    options=[("Go to a blank background, listen, find the line and bring the words back.", True, "A blank screen is better than the wrong words."),
             ("Keep clicking forward until something matches.", False, "That flashes wrong slides at the whole room."),
             ("Put up the next song’s title slide.", False, "That confuses people. Blank, listen, find it.")],
    reflect="What helps you know where the leader is going next?")

presentation_message = lesson(
    "pres_message", "operational", "Sermon slides and scripture",
    why="Scripture on screen helps people follow along. Wrong references or typos pull them out of the message.",
    heart="We handle God’s word carefully, even on a slide.",
    how=["Get the sermon slides by [Saturday noon]. Check every reference against [your church’s Bible translation].",
         "Run through the slides with the speaker’s notes before service if you can.",
         "Advance when the speaker says the first words of the point, not before.",
         "If the speaker skips a point, skip the slide quietly. If they go off-script, leave the current slide up.",
         "After service, save the deck in [your shared folder] for the livestream team."],
    practice="The pastor skips point two. The operator jumps straight to point three as he starts it; nobody sees the skipped slide.",
    question="The pastor reads a verse that isn’t in the slides. What do you do?",
    options=[("Leave the current slide or a plain background up. Don’t try to type it live.", True, "Typing live risks typos in front of everyone."),
             ("Quickly type it into a new slide.", False, "Live typing in front of the room goes wrong. Leave it."),
             ("Put up the next point early.", False, "That jumps ahead of the speaker. Wait.")],
    reflect="What’s your checklist for a sermon deck before Sunday?")

presentation_licence = lesson(
    "pres_licence", "reference", "Lyrics, licences and announcements",
    why="Showing song lyrics and streaming music in church needs the right licences. Getting it wrong can cost the church money.",
    heart="We honour the people who write the songs we sing.",
    how=["Show lyrics only for songs covered by [your church’s licence, e.g. CCLI]. Each slide carries the song’s credit line.",
         "Streaming music needs its own licence [your church’s streaming licence]. If a song isn’t covered, ask [the production lead] before it goes online.",
         "Announcements and the countdown come from [the communications team]. Don’t add or change announcements on your own.",
         "Report the songs you used each week if [your licence] requires it."],
    practice="The worship leader adds a brand-new song on Saturday. The operator checks it’s covered by the church’s licence before building the slides.",
    question="A guest speaker asks you to put up a song you can’t find in the licence list. What do you do?",
    options=[("Check with the production lead before you show it.", True, "They know what the church is covered for."),
             ("Show it. It’s only once.", False, "Once still counts. Check first."),
             ("Refuse and tell the speaker no.", False, "Not your call. Ask the lead.")],
    reflect="Who on your team knows the licence questions best?")

camera_frame = lesson(
    "cam_frame", "operational", "Framing and following the speaker",
    why="For people watching at home or in overflow, the camera is their seat in the room.",
    heart="Help people at home feel present. Never make anyone on screen look bad.",
    how=["Frame the speaker from mid-chest up with a little space in the direction they face.",
         "Move slowly. Let the speaker walk out of frame a little before you follow.",
         "Hold your shot while the director is on another camera; only reframe when you’re not live.",
         "Watch the tally light. If it’s on, you’re live: no zooming or refocusing.",
         "Listen on comms for the director’s calls: ‘ready two’, ‘take two’, ‘clear’."],
    practice="The tally light goes red as the pastor steps left. The operator holds the shot steady and waits for the director to cut away before reframing.",
    question="Your tally light is on and the speaker walks to the edge of your frame. What do you do?",
    options=[("Pan smoothly and slowly to keep them in frame.", True, "Gentle movement on a live shot is fine. Never zoom or refocus live."),
             ("Quickly zoom out to catch them.", False, "Zooming live is jarring. Pan gently."),
             ("Wait for the director to call it.", False, "Keep them in frame. A small, smooth pan.")],
    reflect="What does a good shot of a speaker look like to you?")

camera_privacy = lesson(
    "cam_privacy", "safeguarding", "What never goes on camera",
    why="A livestream is public and permanent. Some moments belong only to the people in the room.",
    heart="We protect people, especially children and people in hard moments, before we capture anything.",
    how=["Never show children’s faces close up. Wide shots of the room only when children are present, unless [your church’s written policy] says otherwise.",
         "Never show people at the altar, praying with someone, crying, or receiving care.",
         "If there’s a medical emergency or disruption, cut to the stage, a wide shot or a holding slide right away.",
         "Respect the ‘no camera’ seating area [where it is in your room].",
         "If you’re not sure, don’t show it. Ask [the production lead] afterwards."],
    practice="During the response time a woman comes forward in tears. The director calls ‘wide on stage’ and the cameras stay off the front.",
    question="Someone collapses in the third row during the stream. What do you do?",
    options=[("Cut away immediately to the stage or a holding slide, and tell the director.", True, "Protect the person first. The safety team handles the rest."),
             ("Keep the camera on so people know what’s happening.", False, "Never. Their emergency isn’t content."),
             ("End the stream without a word.", False, "Cut to a holding slide; the director decides about the stream.")],
    reflect="Which moments in a service do you think should never be filmed?")

stream_check = lesson(
    "cam_stream", "operational", "The livestream checklist",
    why="People at home depend on the stream starting on time and sounding right.",
    heart="The online congregation is still the congregation.",
    how=["Power on cameras and the streaming computer by [time]. Check every camera’s picture and focus.",
         "Confirm the stream audio feed from the audio team, not room microphones.",
         "Start the stream [10 minutes] before service with the countdown slide.",
         "Watch the stream on a phone for one minute to check picture, sound and delay.",
         "If the stream drops, restart it and post a short message in [your stream chat]. Tell the production lead."],
    practice="At 8:50 the operator starts the stream, checks it on a phone, notices the audio is quiet, and asks the audio team to raise the stream send.",
    question="Ten minutes in, viewers say the sound is out of sync. What do you do?",
    options=[("Tell the production lead and follow your church’s fix for delay; post a short note in the chat.", True, "Use the agreed fix and let viewers know."),
             ("Restart everything immediately without telling anyone.", False, "That drops the stream. Check with the lead."),
             ("Ignore it. It’ll catch up.", False, "It usually doesn’t. Act and tell viewers.")],
    reflect="What’s the one check you’ll never skip before going live?")

TEMPLATES = [
    template("production", "production_audio", "Production: Audio",
             "Audio engineers: serving from the booth, line check, mixing for a singing room, microphone failures and feedback.",
             [booth, prod_check, mix, prod_mic, feedback]),
    template("production", "production_presentation", "Production: Presentation",
             "Lyrics and slides: following the leader, sermon slides and scripture, licences and announcements.",
             [booth, presentation_follow, presentation_message, presentation_licence]),
    template("production", "production_camera", "Production: Camera and livestream",
             "Camera operators and stream: framing, what never goes on camera, and the livestream checklist.",
             [booth, camera_frame, camera_privacy, stream_check]),
]
