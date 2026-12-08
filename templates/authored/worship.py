from common import lesson, template

# Worship: shared lessons for everyone on the team, then the vocalist's and the musician's own.

heart_of_leading = lesson(
    "wor_heart", "belief", "Leading people, not performing for them",
    why="From the stage you are helping a room full of people sing to God. What they see in you tells them whether that is safe to do.",
    heart="Worship leading is pastoral. The song is a means; the people meeting God is the point. [Your church’s short statement on worship, in your own words.]",
    how=["Know why each song is in the set: what it says about God, and where it takes the room.",
         "Sing to God first and with the people second. Look up and out, not at your stand the whole time.",
         "If the room isn’t singing, simplify: fewer notes, clearer melody, a line spoken ahead of time.",
         "Keep your life off the stage consistent with what you sing on it. [Your church’s expectations for people who lead from the platform.]"],
    practice="During the bridge the room goes quiet. Instead of a vocal run, the worship leader brings the band down and sings the melody plainly. People start singing again.",
    question="The congregation isn’t singing a new song in the first service. What do you do in the second?",
    options=[("Sing the melody plainly and confidently so people can follow it.", True, "That’s how we do it here. A strong, simple melody invites people in."),
             ("Add harmonies and ad-libs so it sounds fuller.", False, "Fuller isn’t easier to follow. Keep the melody clear until the room knows the song."),
             ("Ask the leader to cut it from the set.", False, "That’s the worship leader’s call, after the service. Today, help people learn it.")],
    reflect="When have you been led well in worship? What did the people on stage do?")

preparing = lesson(
    "wor_prep", "operational", "Preparing for a Sunday",
    why="Rehearsal time is for blending, not learning. When everyone arrives knowing their part, the team can serve the room instead of the charts.",
    heart="Preparation is an act of love for the people you serve with and the people you lead.",
    how=["Confirm or decline your scheduling request in [your scheduling app, e.g. Planning Center Services] within [48 hours]. Block out dates you can’t serve.",
         "Listen through the set with the charts by [Thursday]: keys, form, who starts each song.",
         "Learn your part to the point you can look up. Mark tricky transitions on your chart.",
         "Arrive by [call time] with gear ready: in-ears or headphones, capo, tuner, water.",
         "If you’re sick or can’t make it, tell [your worship leader] directly, not just the app."],
    practice="Wednesday night: a vocalist plays the set on her phone, marks the key change in song three, and texts the leader a question about the bridge before rehearsal, not during it.",
    question="It’s Saturday night and you realize you haven’t learned a song for tomorrow. What now?",
    options=[("Tell the worship leader tonight, learn what you can, and keep your part simple tomorrow.", True, "Honest and early. The leader can plan around it."),
             ("Say nothing and figure it out at rehearsal.", False, "Rehearsal time is for the whole team. A surprise costs everyone."),
             ("Skip Sunday without telling anyone.", False, "The team is counting on you. Tell your leader, always.")],
    reflect="What would help you arrive ready every week: a routine, a reminder, a time slot?")

rehearsal = lesson(
    "wor_rehearsal", "culture", "Rehearsal and soundcheck",
    why="Soundcheck is when the audio team builds your mix. Noise and noodling make their job slow and your Sunday harder.",
    heart="We honour each other’s time. Everyone on the team, on stage and in the booth, is serving.",
    how=["Be set up and tuned by [soundcheck time]. Quiet between songs: no playing while others are being checked.",
         "When audio calls your channel, play or sing what you’ll actually do on Sunday, at Sunday volume.",
         "Ask for monitor changes clearly and one at a time: ‘more keys in my ears, less click.’",
         "Run transitions, not just songs. The gaps between songs are where things go wrong.",
         "Pray together before you walk on stage."],
    practice="The engineer calls the acoustic guitar. The guitarist strums the chorus at full strength for ten seconds and stops. Next.",
    question="Audio is checking the drums. You have a new riff you want to try. What do you do?",
    options=[("Wait. Play it when the leader opens the floor or after check.", True, "Exactly. One instrument at a time while channels are checked."),
             ("Play quietly. It won’t bother anyone.", False, "It bleeds into every open mic. Wait your turn."),
             ("Ask the drummer to stop so you can try it.", False, "Soundcheck order is the engineer’s call.")],
    reflect="What does it look like to make the audio team’s job easier?")

mistakes = lesson(
    "wor_mistakes", "culture", "When something goes wrong on stage",
    why="Everyone misses a cue, a chord or a lyric eventually. How you recover decides whether the room notices.",
    heart="We give each other grace. We don’t glare, we don’t laugh at each other on stage, and we talk it through afterwards, kindly.",
    how=["Keep going. Drop to the simplest version of your part until you’re back.",
         "Watch the worship leader. They may repeat a section to give the band a reset.",
         "Never stop the song unless the leader stops it.",
         "Afterwards, own it in one sentence and move on. No long apologies."],
    practice="The band misses the turnaround into the last chorus. The leader keeps singing the bridge again; on the second time through everyone is together.",
    question="You come in a bar early on the last chorus. What’s your next move?",
    options=[("Drop out, watch the leader, and come back in on the next downbeat.", True, "Calm and quick. The room barely notices."),
             ("Stop and wave the band to restart.", False, "Only the leader stops a song. Keep it moving."),
             ("Play louder so you lead the band into it.", False, "That turns a small miss into a big one.")],
    reflect="How do you want the team to respond when you make a mistake?")

vocal_cues = lesson(
    "wor_vocal", "operational", "Singing on the team: parts, mics and cues",
    why="Several voices only sound like one team when everyone knows their part and their mic.",
    heart="Blend before shine. The best harmony is the one nobody notices on its own.",
    how=["Know your assigned part for each song: melody, high harmony or low harmony. Ask if it isn’t on the chart.",
         "Hold the mic two to four fingers from your mouth and keep it there. Don’t move it away on loud notes; let audio manage level.",
         "Watch the leader for cues: a raised hand for ‘all in’, a pointed finger for ‘you take the line’, a flat palm for ‘drop out’.",
         "When the leader speaks or prays, step back from your mic and stay engaged.",
         "Tell audio after the service, not mid-song, if your monitor or mic had a problem."],
    practice="On the bridge the leader points to the alto for the second line. She sings it, then steps back as the leader brings everyone in.",
    question="You can’t hear yourself in your monitor during the second song. What do you do?",
    options=[("Give the agreed hand signal to the booth and keep singing your part.", True, "Quiet signal, keep serving. Audio will adjust."),
             ("Pull your in-ear out and sing louder.", False, "You’ll strain your voice and drift off pitch. Signal the booth."),
             ("Walk off to the side to fix it.", False, "Stay in your spot. Signal and keep going.")],
    reflect="Which part of singing on a team is newest for you?")

vocal_health = lesson(
    "wor_voice", "operational", "Looking after your voice",
    why="A two-service Sunday is hard on a voice. Singers who warm up and pace themselves are still singing well at the end of the day.",
    heart="Your voice is a gift you bring every week. Taking care of it is part of serving.",
    how=["Warm up for ten minutes before rehearsal: humming, lip trills, gentle slides.",
         "Drink water through the morning. Skip dairy and very cold drinks right before singing.",
         "In rehearsal, mark big notes at half voice; save full voice for services.",
         "If you’re hoarse or sick, tell [your worship leader] as early as you can. Singing through it makes it worse."],
    practice="Between services, a vocalist drinks water, hums quietly for five minutes, and skips the café line where everyone’s talking loudly.",
    question="You wake up Sunday with a scratchy throat. What’s the best call?",
    options=[("Tell the leader now; offer to sing harmony quietly or step out if it gets worse.", True, "Honest and early lets the leader adjust parts."),
             ("Push through. They need you.", False, "That risks your voice for weeks. Tell the leader."),
             ("Don’t show up and don’t say anything.", False, "Always tell your leader.")],
    reflect="What’s one habit that would help your voice on Sundays?")

band_monitors = lesson(
    "wor_band", "operational", "Playing on the team: click, in-ears and the leader",
    why="A band that locks to the click and the leader gives the room something steady to sing on.",
    heart="Serve the song. The best part is often the simplest one that leaves room for the voices.",
    how=["Play to the click and listen for the cue track: count-ins, section calls (‘chorus’, ‘bridge’).",
         "Keep stage volume low. Amps face away from the front rows; drums stay inside the shield if there is one.",
         "Leave space. If the keys have the pad, guitar doesn’t need to fill it too.",
         "Watch the leader for changes the cue track can’t know about: an extra chorus, an open ending.",
         "Ask for your mix by instrument: ‘more kick and bass, less vocals in mine.’"],
    practice="The leader signals one more chorus. The cue track says ‘outro’, but the drummer watches the leader, holds the groove and everyone follows him.",
    question="The leader signals to repeat the bridge but the click track moves on. Who do you follow?",
    options=[("The leader. The tech person will stop or loop the track.", True, "The leader serves the room; the track serves the leader."),
             ("The click. It keeps everyone together.", False, "Not when the leader changes the plan. Follow the leader."),
             ("Stop playing until it’s sorted out.", False, "Keep the groove going while the track catches up.")],
    reflect="Which instrument do you tend to overplay against? How will you leave space for it?")

gear = lesson(
    "wor_gear", "operational", "Gear, set-up and tear-down",
    why="The stage is shared by several teams in a week. Leaving it ready for the next one is part of the job.",
    heart="We look after what the church has been given, and we make the next person’s job easier.",
    how=["Set up only in your marked spot; run cables along the stage edge and tape them down.",
         "Bring your own strings, sticks and spare battery. Church gear stays on stage; personal gear goes home with you.",
         "Tell [the production lead] about anything broken or missing the same day.",
         "At tear-down, coil cables over-under and put things back where you found them."],
    practice="After the last service the guitarist coils his cables over-under, hangs them on the cable rack, and texts the production lead that the DI box on input 7 crackles.",
    question="A cable crackles during rehearsal. What do you do?",
    options=[("Swap it for a spare, put a piece of tape on the bad one, and tell the production lead.", True, "Fixed now, and it won’t be used again by mistake."),
             ("Wiggle it until it works.", False, "It will fail during the service. Swap it."),
             ("Leave it for someone else.", False, "Swap it and tell the production lead.")],
    reflect="What would make set-up faster for your whole team?")

TEMPLATES = [
    template("worship", "worship_vocalist", "Worship: Vocalist",
             "Singers on the worship team: leading people, preparing, rehearsal, mistakes, parts and cues, and voice care.",
             [heart_of_leading, preparing, rehearsal, vocal_cues, mistakes, vocal_health]),
    template("worship", "worship_musician", "Worship: Musician",
             "Instrumentalists on the worship team: leading people, preparing, rehearsal, click and in-ears, mistakes, and gear.",
             [heart_of_leading, preparing, rehearsal, band_monitors, mistakes, gear]),
]
