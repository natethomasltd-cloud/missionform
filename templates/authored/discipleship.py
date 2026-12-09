from common import lesson, template

# Discipleship & Connections: shared lessons, then the group leader's and the connections team's own.

heart = lesson(
    "dc_heart", "belief", "Making disciples, not running programs",
    why="Groups and follow-up can turn into logistics: rosters, sign-ups, reminders. The point is people becoming more like Jesus, together.",
    heart="Jesus made disciples by sharing life with them: meals, questions, failures, prayer. We do the same, a few people at a time. [Your church’s short statement on discipleship, in your own words.]",
    how=["Pray for the people you’re walking with by name, every week.",
         "Point people to Jesus and to Scripture, not to yourself. You don’t have to have every answer.",
         "Measure faithfulness, not attendance: did you show up, listen, pray and follow up?",
         "Connect people to each other, not only to you. A disciple needs a church, not just a leader."],
    practice="A group leader notices one member has been quiet for two weeks. She texts him on Tuesday, not to ask why he missed, but to say she’s praying for him and to ask how his week is going.",
    question="Your group has shrunk from ten to five over the term. What does that tell you?",
    options=[("Ask the five how they’re doing and reach out personally to the five who stopped coming.", True, "People, not numbers. Some will come back; all will know they were missed."),
             ("The group is failing; ask to close it.", False, "Five people growing together is a real group. Talk to your coach before deciding anything."),
             ("Change the curriculum to something more exciting.", False, "Maybe later. First find out what happened from the people themselves.")],
    reflect="Who discipled you? What did they actually do that helped?")

listening = lesson(
    "dc_listening", "culture", "Listening well",
    why="Most people don’t need a fix. They need someone to understand them first. Being heard is often where trust starts.",
    heart="We are quick to listen and slow to speak. We take people’s stories seriously, even when they’re messy.",
    how=["Ask open questions: ‘What’s that been like for you?’ rather than ‘Are you okay?’",
         "Let silence sit for a few seconds. People often say the real thing after a pause.",
         "Reflect back what you heard before you respond: ‘So it sounds like work has been crushing you.’",
         "Ask before you advise: ‘Would it help if I shared what helped me?’",
         "Offer to pray, right then if they’d like."],
    practice="Over coffee, a guest says she’s ‘trying church again’. Instead of explaining the church’s programs, the host asks what made her step away, and listens for ten minutes.",
    question="Someone in your group shares that their marriage is struggling. The group goes quiet. What do you do?",
    options=[("Thank them for trusting the group, offer to pray for them now, and check in with them privately this week.", True, "Honour the risk they took, care for them, and continue in private."),
             ("Quickly share a Bible verse about marriage and move on.", False, "A verse may help later. Right now they need to be heard."),
             ("Invite the group to give advice.", False, "Group advice can overwhelm. Care privately, and involve a pastor if it’s serious.")],
    reflect="When did someone listen to you well? What did they do?")

care_limits = lesson(
    "dc_care_limits", "safeguarding", "When someone needs more than you can give",
    why="Leaders hear hard things: abuse, crisis, addiction, someone who isn’t safe. Knowing what to do protects them and you.",
    heart="We care for people by getting them the right help, not by carrying everything alone. Some things can’t stay between two people.",
    how=["You can keep most things confidential, but never promise to keep a secret. Say early: ‘I’ll keep this private unless someone’s safety is at risk.’",
         "If anyone is in immediate danger, call 911 first.",
         "If someone talks about harming themselves or someone else, stay with them, and call [your pastor or care lead] right away at [number].",
         "If you learn a child or vulnerable adult may be being harmed, tell [your safeguarding lead] the same day. Don’t investigate it yourself. [Your state’s reporting duties.]",
         "Write down what was said, in their words, with the date and time, and give it only to [your safeguarding lead].",
         "Refer, don’t counsel: [your church’s list of counselors, recovery groups and care resources]."],
    practice="After group, a member says he’s been drinking every day and his wife is scared. The leader listens, prays with him, tells him he’d like to bring in the care pastor, and calls the pastor that night with his permission.",
    question="A group member asks you to promise you won’t tell anyone what she’s about to say. What do you say?",
    options=[("‘I’ll keep it private unless someone’s safety is at risk. Then I’d need to get help.’", True, "Honest from the start. She can choose what to share."),
             ("‘Of course, I promise.’", False, "You may not be able to keep that promise. Don’t make it."),
             ("‘Then you’d better not tell me.’", False, "That closes the door. Be honest about your limits and keep listening.")],
    reflect="Who would you call tonight if someone in your group told you something serious? Do you have their number?")

hosting = lesson(
    "dc_host", "operational", "Hosting a group: the first night and every week",
    why="A group lives or dies on whether people feel welcome and know what to expect. Hospitality does more than the content.",
    heart="We open our homes and our lives. Ordinary hospitality is one of the oldest ways the church has grown.",
    how=["Before the first night: confirm the time, place, childcare plan and parking in [your groups app, e.g. Planning Center Groups].",
         "Greet each person at the door by name. Introduce new people to someone before you start.",
         "Keep to a simple rhythm: [your church’s group format, e.g. food, discussion, prayer], and finish when you said you would.",
         "Share the next meeting’s details in [the group’s chat or app] within a day.",
         "Take attendance in [your groups app] so a missing person gets noticed.",
         "If you can’t host one week, tell [your group coach] and the group early."],
    practice="Five minutes before group, the host puts the kettle on, props the door, and has name tags out for the first three weeks, even though it feels awkward.",
    question="A new person arrives ten minutes late and the discussion has started. What do you do?",
    options=[("Pause, welcome them by name, offer a drink, and give a one-line summary of where you are.", True, "Late people are often nervous people. Make it easy."),
             ("Keep going so you don’t interrupt.", False, "They’ll feel invisible. A short pause costs nothing."),
             ("Ask them to come on time next week.", False, "Not on their first night. Welcome first.")],
    reflect="What made you feel welcome the first time you walked into someone’s home?")

discussion = lesson(
    "dc_discussion", "operational", "Leading a discussion",
    why="Good discussion helps people put faith into their own words. A leader who lectures teaches; a leader who asks questions makes disciples.",
    heart="The Bible is our authority, and the group is where we learn to live it out together. [Your church’s guidance on teaching and doctrine in groups.]",
    how=["Read the passage or watch the teaching together before you discuss.",
         "Use three kinds of questions: what does it say, what does it mean, what will we do?",
         "Wait after you ask. If no one answers, rephrase, don’t answer it yourself.",
         "Draw in quieter people by name, gently: ‘What stood out to you?’",
         "When you don’t know an answer, say so and offer to find out. Bring hard questions to [your pastor].",
         "End with one practical step and prayer for each other."],
    practice="When one person keeps answering every question, the leader says, ‘Great thought, let’s hear from a couple of others first,’ and looks round the room.",
    question="A group member says something about God that conflicts with what your church teaches. What do you do?",
    options=[("Thank them, ask what led them there, look at what the passage says together, and follow up with a pastor if needed.", True, "Curious, kind and anchored in Scripture."),
             ("Correct them firmly so no one else is confused.", False, "Correction in front of the group shuts people down. Go to the text together."),
             ("Ignore it and move on.", False, "Gently engage. If it matters, talk with a pastor afterwards.")],
    reflect="What kind of question gets you talking? What kind shuts you down?")

group_health = lesson(
    "dc_group_health", "culture", "Keeping a group open and healthy",
    why="Groups drift: a few people dominate, it becomes a clique, newcomers can’t break in. Healthy groups stay open on purpose.",
    heart="Every group has an empty chair. We expect new people and we expect to send people out to start new groups.",
    how=["Keep one empty chair and pray for who will fill it.",
         "If one person dominates, talk to them privately and kindly. Ask them to help you draw others in.",
         "If conflict comes up between members, address it early, privately, and with [your group coach] if it doesn’t settle.",
         "Look for someone who could co-lead and share the leading with them.",
         "Check in with [your group coach] each [month]. Tell them what’s going well and where you’re stuck."],
    practice="A leader notices two members always talk across the room to each other. After group she asks one of them to sit next to the newcomer next week and help her feel at home.",
    question="One member keeps steering every discussion to their personal struggles. What’s the best first step?",
    options=[("Talk with them privately, care for what they’re carrying, and agree together how the group time works.", True, "Care for the person and protect the group."),
             ("Cut them off in group.", False, "That shames them in front of everyone. Go private first."),
             ("Do nothing; it’ll pass.", False, "Others will quietly stop coming. Act early and kindly.")],
    reflect="Who could you invite to share leading the group with you?")

first_contact = lesson(
    "dc_first_contact", "operational", "Following up with a new guest",
    why="Most guests decide whether to come back within a week. A personal, low-pressure follow-up says ‘you were noticed, and you’re welcome’.",
    heart="We follow up because people matter, not to win them. No pressure, no sales pitch.",
    how=["Contact each new guest within [48 hours] of their visit, using what they told us on [your connect card or form].",
         "Use their name, thank them for coming, and ask one open question: ‘How was your first Sunday?’",
         "Answer questions plainly. If you don’t know, say so and find out.",
         "Record the contact in [your people app, e.g. Planning Center People workflows] so no one gets contacted three times or not at all.",
         "If they ask not to be contacted, record it and stop."],
    practice="Monday afternoon, a connections volunteer sends a short text: ‘Thanks for joining us Sunday! I’m on the welcome team. Any questions about the church or kids’ ministry? Happy to help.’",
    question="A guest replies, ‘Thanks, we’re just looking around.’ What do you do?",
    options=[("Thank them, tell them they’re welcome any time, and record it. No more messages unless they reply.", True, "Respect their pace. The door stays open."),
             ("Send more information about groups and serving.", False, "They told you where they are. Don’t push."),
             ("Ask what they didn’t like.", False, "That puts them on the spot. Leave it open.")],
    reflect="How did you feel the last time a business followed up with you? How should this feel different?")

next_steps = lesson(
    "dc_next_steps", "operational", "Helping someone take a next step",
    why="People who connect to a group or a team are far more likely to stay and grow. Our job is to make the next step clear and small.",
    heart="Everyone is welcome to belong before they believe. We help people take one honest step at a time.",
    how=["Know the next steps your church offers: [e.g. a newcomer’s lunch, groups, serving, baptism, membership class], with dates and how to sign up.",
         "Ask what they’re looking for: friends, kids’ ministry, a way to serve, answers about faith.",
         "Suggest one step that fits, not a list of everything.",
         "Introduce them personally to the leader of that step: a warm hand-off, not just a link.",
         "Check back in [two weeks] to see whether they made it."],
    practice="A couple says they’d like to meet people their age. The volunteer suggests one group nearby, and texts the group leader an introduction with their permission.",
    question="A guest asks how to get baptized. You aren’t sure of the process. What do you say?",
    options=[("‘That’s wonderful. I’ll find out exactly how it works here and get back to you by [day].’", True, "Celebrate, don’t guess, and follow through."),
             ("Tell them what your last church did.", False, "Every church does it differently. Find out how it works here."),
             ("Tell them to look on the website.", False, "A big step deserves a personal answer.")],
    reflect="What next step made the biggest difference for you when you were new?")

privacy = lesson(
    "dc_privacy", "operational", "Their information is a trust",
    why="Guests share phone numbers, addresses, family details and sometimes prayer needs. Handling that carefully is part of being trustworthy.",
    heart="People trust us with their stories. We protect them as carefully as we would want ours protected.",
    how=["Use people’s information only for the reason they gave it to us.",
         "Keep notes in [your people app], not in personal phones, spreadsheets or group chats.",
         "Share prayer needs only with the person’s permission, and only as much as they agreed.",
         "Never add someone to a list, chat or newsletter without asking first.",
         "If you leave the team, delete any contact details you kept and tell [your connections lead]."],
    practice="A guest asks for prayer about a job loss. The volunteer asks, ‘Is it okay if I share that with our prayer team, first name only?’ and records her answer.",
    question="A friend on another team asks for a new guest’s number so they can invite them to their small group. What do you do?",
    options=[("Offer to ask the guest first, or pass your friend’s details to the guest instead.", True, "The guest decides who gets their number."),
             ("Give it. It’s for a good reason.", False, "Good reasons still need permission."),
             ("Say no and leave it there.", False, "Help the connection happen another way, with the guest’s say.")],
    reflect="What would make you trust a church with your family’s details?")

TEMPLATES = [
    template("discipleship_connections", "discipleship_group_leader", "Discipleship: Group Leader",
             "People who lead or host small groups: discipleship, listening, safeguarding limits, hosting, leading discussion and keeping a group healthy.",
             [heart, listening, care_limits, hosting, discussion, group_health]),
    template("discipleship_connections", "connections_guest_followup", "Connections: Guest Follow-up",
             "People who follow up with guests and help them find a next step: discipleship, listening, safeguarding limits, first contact, next steps and privacy.",
             [heart, listening, care_limits, first_contact, next_steps, privacy]),
]
