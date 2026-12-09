from common import lesson, template
from discipleship import care_limits

# Leadership: shared lessons for anyone who leads volunteers, then the team leader's and the mentor's own.

shepherd = lesson(
    "ld_heart", "belief", "Leading like a shepherd",
    why="Volunteers rarely leave because a task was hard. They leave because nobody noticed them. How you lead decides whether people stay and grow.",
    heart="Jesus led by serving. We lead people before we lead tasks, and we measure our leading by how the people on our team are doing. [Your church’s statement on leadership, in your own words.]",
    how=["Know every person on your team by name, and something about their life outside Sunday.",
         "Pray for your team regularly, by name.",
         "Thank people specifically: what they did and why it mattered.",
         "Protect people from burnout. Serving should fit into a healthy life, not take it over.",
         "Stay under authority yourself: [who you report to] and [how often you meet]."],
    practice="Before the service a team leader walks the line of volunteers, asks one how her mum’s surgery went, and thanks another by name for covering last week.",
    question="Your strongest volunteer is serving every week and looks exhausted. What do you do?",
    options=[("Thank them, ask honestly how they’re doing, and give them a week off, even if it’s harder for you.", True, "The person matters more than the schedule."),
             ("Keep scheduling them. They haven’t complained.", False, "Faithful people rarely complain until they quit. Ask."),
             ("Ask them to recruit someone to replace them.", False, "Recruiting is your job. Care for them first.")],
    reflect="Think of the best leader you’ve served under. What did they do that you want to copy?")

scheduling = lesson(
    "ld_schedule", "operational", "Building a team and a schedule",
    why="A team that depends on one or two people is one cold away from a bad Sunday. A healthy rotation keeps people fresh and gives new people room.",
    heart="We would rather serve well with a rested team than often with a tired one.",
    how=["Schedule in [your scheduling app, e.g. Planning Center Services] at least [three weeks] ahead.",
         "Aim for a rotation of [every other week or once a month] per person, unless someone asks for more.",
         "Respect blockout dates. Don’t ask people to override them.",
         "Keep a backup for every role and know who to call first.",
         "Chase declined or unanswered requests by [Wednesday]. A personal message beats a second automated one.",
         "Look at who hasn’t served in a while and check in with them, not just their schedule."],
    practice="On the first of the month a team leader schedules five weeks ahead, sees one role has nobody spare, and asks the pastor to pray with her about who to invite.",
    question="It’s Saturday night and a volunteer drops out sick. What’s your first move?",
    options=[("Thank them, tell them to rest, and call your backup.", True, "Care first, then cover the gap."),
             ("Ask them to come anyway if they can.", False, "Sick people should stay home. Call your backup."),
             ("Cover the role yourself without telling anyone.", False, "Sometimes you will, but tell your team and keep growing backups.")],
    reflect="Which role on your team has no backup right now?")

inviting = lesson(
    "ld_invite", "culture", "Inviting people onto the team",
    why="Most people who serve started because someone asked them personally. A sign-up sheet rarely builds a team.",
    heart="An invitation says ‘I see something in you.’ We invite people to grow, not just to fill a gap.",
    how=["Watch for people who already care: the guest who stacks chairs, the parent who asks questions.",
         "Invite in person, and say what you noticed: ‘I see how you welcome people.’",
         "Tell them what it involves honestly: time, training, rotation.",
         "When they say yes, start them on [the pathway for that role] so they learn how we do it here before their first Sunday.",
         "If they say no or not now, thank them warmly. The door stays open."],
    practice="After the service, a team leader tells a regular attender, ‘I’ve noticed you always make new people feel at home. Would you think about joining the welcome team? Here’s what it would look like.’",
    question="You need two more people next month. What’s the best way to find them?",
    options=[("Ask two or three specific people personally, telling them what you’ve seen in them.", True, "Personal, honest and about them, not just the gap."),
             ("Make an announcement from the stage.", False, "It may help, but personal invitations work far better."),
             ("Put anyone who says yes straight onto the schedule.", False, "Start them on the pathway first so they’re ready.")],
    reflect="Who has already shown they care about what your team does?")

readiness = lesson(
    "ld_readiness", "culture", "The readiness conversation",
    why="Before someone serves on their own, a leader sits down with them. It’s how we make sure they’re ready, they’re supported, and serving is right for them.",
    heart="Readiness is a decision made by people, with a name and a date, not a number. Nobody is ranked. ‘Not yet’ is a kind answer when it comes with a next step.",
    how=["Read what their mentor wrote, and look at where they are on their pathway.",
         "Meet in person. Ask how it’s gone, what they’ve enjoyed and what worries them.",
         "Check the practical things: [safeguarding requirements for the ministry], availability, any questions about how we do things here.",
         "Decide together: ready, not yet with a clear next step, or a different role that fits better.",
         "Record your decision in MissionForm with a note. It carries your name and today’s date.",
         "Tell them clearly what happens next and when their first Sunday is."],
    practice="Over coffee a team leader asks a new volunteer what surprised her on her shadow Sunday. She says she wasn’t sure what to do if a child got hurt, so they walk through it together before he records ‘ready’.",
    question="A volunteer has done every lesson but seemed unsure on their shadow Sunday. What do you decide?",
    options=[("Talk it through; if they’re not ready, say ‘not yet’ and plan one more shadow Sunday with their mentor.", True, "Honest, kind and with a clear next step."),
             ("Mark them ready. They finished everything.", False, "Finishing lessons isn’t the same as being ready. Talk first."),
             ("Quietly stop scheduling them.", False, "Silence hurts more than ‘not yet’. Have the conversation.")],
    reflect="What would make ‘not yet’ feel like encouragement rather than rejection?")

hard_conversations = lesson(
    "ld_hard", "culture", "Hard conversations",
    why="Sooner or later someone keeps showing up late, speaks harshly to a teammate, or needs to step back. Avoiding it hurts the person and the team.",
    heart="We speak the truth in love. Correction is private, prompt, specific and kind, and it always aims at restoring the person.",
    how=["Talk privately and soon. Don’t let it build for months.",
         "Be specific about what happened and its effect: ‘You’ve been late three Sundays, and the team starts short-handed.’",
         "Ask for their side and listen. There is often a story you don’t know.",
         "Agree what changes, and when you’ll check in again.",
         "If someone needs to step back from serving, tell them face to face and explain how they can return. Involve [your staff contact] first.",
         "Anything involving safety or safeguarding goes straight to [your safeguarding lead]."],
    practice="A leader asks a volunteer to stay after rehearsal, tells him the sarcastic comments are hurting a newer team member, listens to what’s been going on at work, and agrees they’ll talk again in two weeks.",
    question="Two volunteers on your team have stopped speaking to each other. What do you do first?",
    options=[("Talk with each one privately, listen, then bring them together if they’re willing.", True, "Listen first, then help them reconcile."),
             ("Schedule them on different weeks and say nothing.", False, "That hides the problem. It will come back."),
             ("Raise it in the team meeting.", False, "Public correction shames people. Start privately.")],
    reflect="Which conversation have you been putting off?")

mentor_role = lesson(
    "ld_mentor", "culture", "What a mentor is (and isn’t)",
    why="New volunteers learn more from one person walking alongside them than from any lesson. A mentor turns training into belonging.",
    heart="A mentor is a friend for the first few weeks: someone who shows the way, answers questions and cheers people on. Not an inspector.",
    how=["Reach out within [a week] of being assigned. Introduce yourself and suggest a time to meet.",
         "Meet before their shadow Sunday: share how you started and what you wish you’d known.",
         "Answer questions honestly. If you don’t know, find out.",
         "Pray for them, and tell them you are.",
         "When you think they’re ready, or not yet, tell their leader. The leader makes the call with them."],
    practice="A mentor texts a new volunteer: ‘Hi, I’ll be your mentor on the welcome team! Coffee after second service next week? I’ll show you where everything is.’",
    question="Your mentee hasn’t replied to your message for a week. What do you do?",
    options=[("Try once more in a different way, a call or a word on Sunday, and let their leader know.", True, "Persistent, kind, and keeps the leader in the loop."),
             ("Assume they’ve lost interest.", False, "People get busy. Try once more."),
             ("Message every day until they answer.", False, "That feels like pressure. Try once more, then tell their leader.")],
    reflect="Who helped you find your feet when you started something new?")

shadow = lesson(
    "ld_shadow", "operational", "Running a shadow Sunday",
    why="A shadow Sunday lets someone see the role for real without the weight of doing it alone. It’s where lessons become muscle memory.",
    heart="We show, then do together, then watch them do it. Nobody is thrown in at the deep end.",
    how=["Confirm the Sunday they asked for in MissionForm, or suggest another one, and tell them when and where to meet.",
         "Arrive early together. Walk through the set-up, who’s who, and where things are.",
         "Let them watch first, then do parts with you, then lead a part while you stand beside them.",
         "Point out the moments that matter: [the key moments for this role].",
         "Afterwards, take ten minutes to talk: what went well, what felt hard, what they want to practise.",
         "Record the shadow step as done, and write your feedback while it’s fresh."],
    practice="On a shadow Sunday a mentor greets the first families with the new volunteer beside her, then hands him the clipboard for the second service and stays two steps away.",
    question="Halfway through the shadow Sunday something urgent comes up on your team. What do you do?",
    options=[("Hand them to another experienced volunteer, explain why, and pick up again after.", True, "They’re never left alone, and they learn how the team handles surprises."),
             ("Leave them to work it out.", False, "A shadow Sunday is about not being alone. Hand them over."),
             ("Send them home early.", False, "There’s still a lot to learn. Find someone to stand with them.")],
    reflect="What do you remember from your own first Sunday serving?")

feedback = lesson(
    "ld_feedback", "culture", "Giving feedback that helps",
    why="New volunteers want to know how they’re doing. Clear, kind feedback builds confidence; silence or vague praise doesn’t.",
    heart="We encourage specifically and correct gently, so people grow and keep serving. [At your church, volunteers can read the feedback their mentor writes, unless you’ve chosen otherwise.]",
    how=["Start with what went well, specifically: ‘You remembered the family’s names from last week.’",
         "Name one thing to work on, not five, and say how: ‘Next time, walk them to the room rather than pointing.’",
         "Write it the way you’d say it to their face. Assume they will read it.",
         "If you think they’re ready for the conversation with their leader, say so, and why.",
         "Keep anything sensitive out of written feedback; talk to their leader instead."],
    practice="After a shadow Sunday a mentor writes: ‘You were great with the first-time family. Next week, try introducing them to a kids’ volunteer instead of just pointing. I think you’re ready to talk with the team leader.’",
    question="Your mentee was friendly but kept leaving their post to chat. What feedback do you write?",
    options=[("Thank them for how warm they were, and explain why staying at the door matters, with one practical tip.", True, "Specific encouragement, one clear thing to work on."),
             ("‘Great job!’", False, "Kind, but it doesn’t help them grow."),
             ("A list of everything they got wrong.", False, "Too much at once. Pick the one thing that matters most.")],
    reflect="What’s the most helpful feedback you’ve ever been given? How was it said?")

TEMPLATES = [
    template("leadership", "leadership_team_leader", "Leadership: Team Leader",
             "People who lead a serving team: shepherding, safeguarding limits, scheduling, inviting, the readiness conversation and hard conversations.",
             [shepherd, care_limits, scheduling, inviting, readiness, hard_conversations],
             equip_description="Leading volunteers: people first, then the practical work of building and caring for a team."),
    template("leadership", "leadership_mentor", "Leadership: Mentor",
             "Experienced volunteers who walk alongside new ones: shepherding, safeguarding limits, the mentor’s role, shadow Sundays, feedback and readiness.",
             [shepherd, care_limits, mentor_role, shadow, feedback, readiness],
             equip_description="Walking alongside new volunteers: showing the way, shadow Sundays and honest encouragement."),
]
