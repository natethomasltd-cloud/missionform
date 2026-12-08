# Shared shape for hand-written MissionForm starter templates (MF-013). Each template is the six prototype stages:
# the church-wide foundations (covered by the foundations pathway when a role pathway is built), the role's own
# lessons in Equip, then mentor, shadow, reflection, the leader conversation, the first Sunday and growth.
# Anything church-specific is a [bracketed blank] the church fills in before its named approver approves it.

FOUNDATION_STAGES = [
    {"key": "belong", "name": "Belong", "description": "A personal welcome. Who we are, what we believe, why we exist.",
     "activities": [{"key": "welcome", "kind": "welcome", "title": "A welcome from [your pastor]"},
                    {"key": "who", "kind": "lesson", "title": "Who we are", "document": "who"},
                    {"key": "why", "kind": "lesson", "title": "Why we serve", "document": "why"}]},
    {"key": "understand", "name": "Understand", "description": "Why we serve and how we care for people.",
     "activities": [{"key": "care", "kind": "lesson", "title": "How we care for people", "document": "care"},
                    {"key": "expect", "kind": "lesson", "title": "What to expect when you serve", "document": "expect"}]},
]

AFTER_EQUIP = [
    {"key": "experience", "name": "Experience", "description": "Serve alongside a mentor, then reflect together.",
     "activities": [{"key": "mentor", "kind": "mentor", "title": "Meet your mentor"},
                    {"key": "shadow", "kind": "shadow", "title": "Shadow a Sunday"},
                    {"key": "reflect", "kind": "reflect", "title": "Reflect together"}]},
    {"key": "serve", "name": "Serve", "description": "A conversation with your leader, then your first Sunday.",
     "activities": [{"key": "convo", "kind": "convo", "title": "Conversation with your leader"},
                    {"key": "first", "kind": "first", "title": "Your first Sunday"}]},
    {"key": "grow", "name": "Grow", "description": "Encouragement, refreshers and, in time, leading others.",
     "activities": [{"key": "refresh", "kind": "refresh", "title": "Refresher and encouragement"},
                    {"key": "lead", "kind": "lead", "title": "Interested in leading?"}]},
]


def lesson(key, category, title, why, heart, how, practice, question, options, reflect):
    """One lesson document: the prototype's seven parts. options: (text, best, note)."""
    assert sum(1 for o in options if o[1]) == 1, f"{key}: exactly one best answer"
    return {"key": key, "scope": "ministry", "category": category, "title": title,
            "body": {"kind": "lesson", "why": why, "heart": heart, "how": how, "practice": practice,
                     "scenario": {"question": question, "options": [{"text": t, "best": b, "note": n} for t, b, n in options]},
                     "reflect": reflect}}


def template(family, name, title, description, docs, equip_description="What your role needs: practical how-to and real situations."):
    equip = {"key": "equip", "name": "Equip", "description": equip_description,
             "activities": [{"key": d["key"], "kind": "lesson", "title": d["title"], "document": d["key"]} for d in docs]}
    return {"family": family, "name": name, "title": title, "description": description, "requires": ["church_wide"],
            "documents": docs, "stages": FOUNDATION_STAGES + [equip] + AFTER_EQUIP}
