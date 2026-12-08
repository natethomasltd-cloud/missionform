from common import lesson, template

# Safety team. Emergency content needs the church's named approver before anyone sees it, and a church should have
# its plans reviewed by local fire, EMS and law enforcement. These templates deliberately do not teach use of force,
# restraint or armed security: that is a decision for the church's leaders, insurer and state law, and lives in the
# church's own written policy.

role = lesson(
    "safe_role", "emergency", "What the safety team is, and isn’t",
    why="A safety team lets everyone else worship without worrying. That only works if each person knows exactly what they do, and what they don’t.",
    heart="We watch over people so they can meet God. We serve with calm, kindness and a clear head.",
    how=["Your job is to notice, communicate and help: watch the doors and the room, report what you see, and assist people.",
         "Call 911 first for any real emergency. We support professional responders; we don’t replace them.",
         "Know your post, your radio channel and your team lead before the service starts.",
         "Use of force, restraint and carrying weapons are governed by [your church’s written security policy], approved by [your elders] and checked with [your insurer] and state law. This lesson does not teach them.",
         "Keep what you see confidential. Talk about incidents only with the team and leaders who need to know."],
    practice="Before service, the team lead walks the posts: two at the main doors, one at the Next Gen hallway, one roaming. Everyone checks their radio and knows who calls 911.",
    question="A man is pacing near the back and seems agitated, but hasn’t done anything. What’s your role right now?",
    options=[("Watch, stay nearby, let your team lead know on the radio, and be ready to greet him kindly.", True, "Notice, communicate, stay calm. That’s the job."),
             ("Ask him to leave.", False, "He hasn’t done anything. Watch, report and be friendly."),
             ("Ignore it unless he does something.", False, "Noticing early is the whole point. Tell your lead.")],
    reflect="Which part of this role feels most natural to you, and which feels least?")

radio = lesson(
    "safe_radio", "operational", "Radios and plain language",
    why="In a real emergency the radio is how the team moves together. Confusing calls cost time.",
    heart="Clear and calm on the radio keeps the whole team clear and calm.",
    how=["Press, pause a second, then speak. Say who you’re calling, then who you are: ‘Team lead, north doors.’",
         "Use plain language, not codes: ‘medical, third row left side, man unresponsive’ beats a code number. [Your church’s list of agreed phrases, if any.]",
         "Keep calls short. Say what, where, and what you need.",
         "Don’t say names or medical details on the radio. Others may be listening.",
         "If you hear ‘all units hold’ or ‘emergency traffic’, stop talking until the lead clears it."],
    practice="‘Team lead, north doors. Medical in the lobby by the café, woman dizzy and sitting down, conscious. Need the first aid kit.’ ‘Copy, kit on the way.’",
    question="Which call is best?",
    options=[("‘Team lead, Next Gen hallway. Child separated from parent at check-in desk. Need a Next Gen leader.’", True, "Who, where, what, what you need. No names."),
             ("‘Code Adam! Code Adam!’", False, "Not everyone knows the codes. Use plain words and the location."),
             ("‘Hey, can someone come to the kids area? Little Ava Johnson can’t find her mom.’", False, "No names on the radio. Say where and what you need.")],
    reflect="Practise one call out loud: what, where, what you need.")

medical = lesson(
    "safe_medical", "emergency", "Medical emergency during a service",
    why="Cardiac arrests, falls, diabetic emergencies and fainting happen in churches every week. The first few minutes decide a lot.",
    heart="Move toward the person with calm and dignity. Protect their privacy while you help.",
    how=["Check the scene is safe, then check the person: are they responsive and breathing normally?",
         "If they’re not responsive or not breathing normally, point at one person: ‘You, call 911.’ Point at another: ‘You, get the AED [from where it is].’",
         "Start CPR if you’re trained, and use the AED as soon as it arrives. It talks you through the steps.",
         "Radio the team lead with the location. Send someone to meet EMS at [your EMS entrance] and clear the path.",
         "Give the person privacy: a small screen of people facing out, cameras cut away, the service paused or moved on as [your pastor] decides.",
         "Help only within your training. Write down times and what you saw for EMS."],
    practice="A man slumps in his seat during the message. A team member checks him: he isn’t breathing normally. She points: ‘You, call 911. You, AED from the lobby.’ She starts compressions. The team lead sends another member to the side door to meet the ambulance.",
    question="Someone collapses and isn’t breathing normally. A crowd gathers and everyone is looking at each other. What do you do first?",
    options=[("Point at specific people: one calls 911, one gets the AED. Start CPR if trained.", True, "Named jobs beat ‘someone call 911’. Every minute counts."),
             ("Ask loudly if there’s a doctor in the room and wait.", False, "Call 911 and get the AED first; a doctor can help after."),
             ("Move them to a quieter room.", False, "Don’t move them. Start help where they are.")],
    reflect="Do you know where your church’s AED and first aid kits are? Are you CPR certified, or could you be? [Your church’s training offer.]")

evacuate = lesson(
    "safe_evacuate", "emergency", "Fire, evacuation and severe weather",
    why="When people have to move fast, they follow whoever is calm and clear. That’s you.",
    heart="Everyone out, everyone accounted for, especially the children.",
    how=["Fire alarm or smoke: evacuate. Direct people to the nearest exit, not the door they came in. Meet at [your assembly point].",
         "Next Gen rooms stay with their leaders and go to [the kids’ assembly point]. Parents collect children there, not from the rooms.",
         "Help anyone who needs it: wheelchairs, walkers, parents with several small children. [Your plan for people who can’t use stairs.]",
         "Never go back in. Tell the fire department who might still be inside and where.",
         "Tornado warning: move everyone to [your shelter areas: interior rooms on the lowest floor, away from windows]. A watch means be ready; a warning means move now.",
         "Account for the team and the children before anyone leaves the assembly point."],
    practice="The fire alarm sounds during the second song. The team lead calls ‘evacuate’ on the radio, the worship leader asks people to follow the ushers, and a team member holds the north doors open, pointing people to the parking-lot assembly point.",
    question="The fire alarm goes off and a mother runs toward the kids’ hallway to get her son. What do you do?",
    options=[("Tell her calmly that kids leave with their leaders and she’ll find him at the kids’ assembly point, and walk her there.", True, "That’s the plan. Running against the crowd is dangerous, and her son is already moving with his leader."),
             ("Let her go. It’s her child.", False, "Kids’ rooms evacuate with their leaders. Send her to the meeting point."),
             ("Send someone back in to get the boy.", False, "Never send people back in. Leaders bring the children out.")],
    reflect="Walk your building this week: where are the exits, the assembly points and the shelter areas?")

lost_child = lesson(
    "safe_child", "safeguarding", "A lost or missing child",
    why="Most missing children are found in minutes. Acting fast and together is what keeps it that way.",
    heart="Every child is precious. We act fast, without panic, and stay with the family.",
    how=["Get a description from the parent: name, age, clothes, where last seen. Stay with the parent or assign someone to.",
         "Radio the team: ‘missing child’, the description and last place seen. No full names on the radio.",
         "Team members go to every exit and watch who leaves with a child. [Your church’s exit plan.]",
         "Next Gen checks rooms, bathrooms and the check-in list. Others check the obvious places: café, playground, parents’ car.",
         "If the child isn’t found within [your policy’s time, e.g. 5–10 minutes], call 911.",
         "Custody concerns: if a parent says someone isn’t allowed to collect their child, tell the Next Gen leader. Pickup only ever happens with the matching security tag. [Your church’s policy.]"],
    practice="A dad can’t find his four-year-old after service. A team member radios the description, two team members cover the main and side doors, and Next Gen finds her in the bathroom by the café in three minutes.",
    question="A parent tells you their child is missing. What’s your first move?",
    options=[("Get the description, radio the team, and get people to the exits.", True, "Description, radio, exits. Fast and together."),
             ("Search the building yourself first so you don’t cause a panic.", False, "One person searching is too slow. Radio the team."),
             ("Announce the child’s full name from the stage.", False, "Not first, and full names can put a child at risk. Follow your plan.")],
    reflect="Where are the exits a child could leave by in your building?")

deescalate = lesson(
    "safe_deescalate", "emergency", "A disruptive or upset person",
    why="Most disruptions are someone in distress, not someone dangerous. How we respond in the first minute usually decides how it ends.",
    heart="Everyone who walks in is someone God loves. We protect the room and treat the person with dignity.",
    how=["Approach with a partner, never alone. Stand at an angle, a couple of steps away, hands open and visible.",
         "Speak low and slow. Use their name if you know it. Listen more than you talk: ‘It sounds like you’re really upset. Let’s step out and talk.’",
         "Offer a quieter place and something to drink. Give choices, not commands.",
         "Don’t argue, don’t touch, and don’t block their way out.",
         "If there’s a weapon, a threat to someone, or it’s getting worse, step back, keep people away and call 911. Anything beyond that follows [your church’s written security policy].",
         "Afterwards, write it up (see ‘Writing it up’)."],
    practice="A man stands during the message and shouts at the pastor. Two team members walk over calmly, crouch beside him and quietly ask if he’d like to talk in the lobby. He follows them out; the pastor carries on.",
    question="A woman is shouting in the lobby and won’t calm down. She isn’t threatening anyone. What do you do?",
    options=[("Approach with a partner, speak calmly, listen, and offer a quieter place to talk.", True, "Calm, two people, choices. Most situations end there."),
             ("Tell her she has to leave right now.", False, "Commands raise the temperature. Listen first."),
             ("Take her by the arm and walk her outside.", False, "Never touch. Offer, don’t force.")],
    reflect="What helps you stay calm when someone is angry with you?")

report = lesson(
    "safe_report", "operational", "Writing it up and looking after each other",
    why="A clear record helps the church learn, protects the people involved and answers questions later.",
    heart="We tell the truth simply, protect people’s privacy, and look after the team after hard moments.",
    how=["Write an incident report in [your church’s incident form] the same day: what happened, when, where, who responded, what was done. Facts, not opinions.",
         "Include anything handed to EMS or police, and the names of responding officers or crews if you have them.",
         "Keep it private. Reports go to [the safety team lead and the person your church names], not the group chat.",
         "Debrief as a team after anything serious: what went well, what to change.",
         "Hard calls stay with you. Talk to [your pastor or care team] if something you saw is weighing on you."],
    practice="After a fainting during the first service, the team member who responded writes the report before the second service: time, location, what he saw, that EMS checked her and she went home with family.",
    question="After a medical call, someone in the volunteer group chat asks ‘who was that and what happened?’ What do you do?",
    options=[("Don’t share details. Say it was handled and point them to the team lead if they need to know.", True, "Privacy first. The report goes to the right people only."),
             ("Share what happened so people can pray.", False, "The family decides what to share. Keep it private."),
             ("Ignore the message.", False, "A short, kind answer that protects privacy is better.")],
    reflect="Who can you talk to after a hard Sunday?")

TEMPLATES = [
    template("safety", "safety_team", "Safety Team",
             "The safety team: role and limits, radios, medical emergencies, evacuation and severe weather, a lost child, de-escalation, and incident reports. Have your plans reviewed by local fire, EMS and police. Use of force and armed security are not taught here; they belong to your church’s written policy.",
             [role, radio, medical, evacuate, lost_child, deescalate, report]),
]
