#!/usr/bin/env python3
"""Build the synthetic Fola Teacher -> Student distillation text corpus for SlapRF.

Generates ~5,650 utterances across four balanced pillars:
  1. Exhaustive FPV lap-time & split-number callouts (integers, tenths, .0X, .XY, last lap)
  2. Diverse FPV pilot callsigns, real international names, & race event outcomes
  3. SlapRF Race Control, bracket stages, VTX bands/channels/frequencies, & system alerts
  4. Studio phonetically balanced general English (IEEE Harvard + CMU Arctic + general numbers)

Outputs:
  - <out-dir>/corpus.jsonl  (id, category, seed_offset, piper_text, teacher_text)
  - <out-dir>/metadata.csv  (LJSpeech single-speaker format: id|piper_text)
"""

from __future__ import annotations

import argparse
import html
import json
import os
import random
import re
from collections import Counter
from pathlib import Path
from typing import Dict, List, Tuple

ONES = [
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
    "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
    "seventeen", "eighteen", "nineteen",
]
TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]

ORDINALS = {
    1: ("1st", "first"),
    2: ("2nd", "second"),
    3: ("3rd", "third"),
    4: ("4th", "fourth"),
    5: ("5th", "fifth"),
    6: ("6th", "sixth"),
    7: ("7th", "seventh"),
    8: ("8th", "eighth"),
}


def int_to_words(n: int) -> str:
    if n < 0:
        return "minus " + int_to_words(-n)
    if n < 20:
        return ONES[n]
    if n < 100:
        t, r = divmod(n, 10)
        return TENS[t] if r == 0 else f"{TENS[t]} {ONES[r]}"
    if n < 1000:
        h, r = divmod(n, 100)
        return f"{ONES[h]} hundred" if r == 0 else f"{ONES[h]} hundred {int_to_words(r)}"
    if n < 10000:
        th, r = divmod(n, 1000)
        return f"{ONES[th]} thousand" if r == 0 else f"{ONES[th]} thousand {int_to_words(r)}"
    return str(n)


# Diverse FPV callsigns + international & English first names.
# Tuple format: (piper_display_name, teacher_spoken_name)
PILOTS: List[Tuple[str, str]] = [
    # Iconic & realistic FPV racing callsigns
    ("Vanover", "Vanover"),
    ("Heads Up", "Heads Up"),
    ("MinChan", "Min Chan"),
    ("Faerry", "Faerry"),
    ("Maverick", "Maverick"),
    ("OneEye", "One Eye"),
    ("BigRamon", "Big Ramon"),
    ("BMSThomas", "B M S Thomas"),
    ("MeWo", "Me Wo"),
    ("FreeLove", "Free Love"),
    ("Nurk", "Nurk"),
    ("Botgrinder", "Botgrinder"),
    ("Steele", "Steele"),
    ("Le Drib", "Le Drib"),
    ("Bardwell", "Bardwell"),
    ("Killian", "Killian"),
    ("Pawel", "Pawel"),
    ("Hyperion", "Hyperion"),
    ("Valkyrie", "Valkyrie"),
    ("Zephyr", "Zephyr"),
    ("Kestrel", "Kestrel"),
    ("Phantom", "Phantom"),
    ("Shadow", "Shadow"),
    ("Blaze", "Blaze"),
    ("Vortex", "Vortex"),
    ("Apex", "Apex"),
    ("Nitro", "Nitro"),
    ("Turbo", "Turbo"),
    ("Falcon", "Falcon"),
    ("Cobra", "Cobra"),
    ("Striker", "Striker"),
    ("Bandit", "Bandit"),
    ("Ghost", "Ghost"),
    ("Raptor", "Raptor"),
    ("Horizon", "Horizon"),
    ("Nova", "Nova"),
    ("Orion", "Orion"),
    ("Titan", "Titan"),
    ("Spectre", "Spectre"),
    ("Cipher", "Cipher"),
    ("Echo", "Echo"),
    ("Delta", "Delta"),
    ("Sierra", "Sierra"),
    ("Tango", "Tango"),
    ("Foxtrot", "Foxtrot"),
    ("Skywalker", "Skywalker"),
    ("Thunder", "Thunder"),
    ("Tempest", "Tempest"),
    ("Mirage", "Mirage"),
    ("Nebula", "Nebula"),
    ("Pulse", "Pulse"),
    ("Drift", "Drift"),
    ("Vector", "Vector"),
    ("Quasar", "Quasar"),
    ("Comet", "Comet"),
    ("Rocket", "Rocket"),
    ("Viper", "Viper"),
    ("MachOne", "Mach One"),
    ("Redline", "Redline"),
    ("Afterburner", "Afterburner"),
    ("Propwash", "Propwash"),
    ("Powerloop", "Powerloop"),
    ("SplitS", "Split S"),
    ("AirMode", "Air Mode"),
    ("FullSend", "Full Send"),
    ("ZeroGrav", "Zero Grav"),
    ("Skyline", "Skyline"),
    ("Wildcard", "Wildcard"),
    ("Outlaw", "Outlaw"),
    ("Renegade", "Renegade"),
    ("Catalyst", "Catalyst"),
    ("Onyx", "Onyx"),
    ("Cobalt", "Cobalt"),
    ("Crimson", "Crimson"),
    ("Obsidian", "Obsidian"),
    ("Glacier", "Glacier"),
    ("Avalanche", "Avalanche"),
    ("Cyclone", "Cyclone"),
    ("Typhoon", "Typhoon"),
    ("Monsoon", "Monsoon"),
    ("Spartan", "Spartan"),
    ("Viking", "Viking"),
    ("Samurai", "Samurai"),
    ("Shogun", "Shogun"),
    ("Ronin", "Ronin"),
    ("Nomad", "Nomad"),
    ("Ranger", "Ranger"),
    ("Scout", "Scout"),
    ("Hawkeye", "Hawkeye"),
    ("Nighthawk", "Nighthawk"),
    ("Firebird", "Firebird"),
    ("Phoenix", "Phoenix"),
    ("Griffin", "Griffin"),
    ("Pegasus", "Pegasus"),
    ("Kraken", "Kraken"),
    ("Hydra", "Hydra"),
    ("Mantis", "Mantis"),
    ("Hornet", "Hornet"),
    ("Wasp", "Wasp"),
    ("Yellowjacket", "Yellowjacket"),
    # Diverse human names (American, European, Latin, East/South Asian, Nordic)
    ("Miguel", "Miguel"),
    ("Alex", "Alex"),
    ("Evan", "Evan"),
    ("Jordan", "Jordan"),
    ("Taylor", "Taylor"),
    ("Morgan", "Morgan"),
    ("Casey", "Casey"),
    ("Riley", "Riley"),
    ("Cameron", "Cameron"),
    ("Quinn", "Quinn"),
    ("Avery", "Avery"),
    ("Parker", "Parker"),
    ("Hayden", "Hayden"),
    ("Logan", "Logan"),
    ("Lucas", "Lucas"),
    ("Mateo", "Mateo"),
    ("Sebastian", "Sebastian"),
    ("Liam", "Liam"),
    ("Noah", "Noah"),
    ("Ethan", "Ethan"),
    ("Mason", "Mason"),
    ("Oliver", "Oliver"),
    ("Elijah", "Elijah"),
    ("James", "James"),
    ("Benjamin", "Benjamin"),
    ("Henry", "Henry"),
    ("Daniel", "Daniel"),
    ("Marcus", "Marcus"),
    ("Carlos", "Carlos"),
    ("Diego", "Diego"),
    ("Javier", "Javier"),
    ("Rafael", "Rafael"),
    ("Andre", "Andre"),
    ("Kenji", "Kenji"),
    ("Hiro", "Hiro"),
    ("Takeshi", "Takeshi"),
    ("Sora", "Sora"),
    ("Yuki", "Yuki"),
    ("Minho", "Minho"),
    ("Joon", "Joon"),
    ("Wei", "Wei"),
    ("Chen", "Chen"),
    ("Arjun", "Arjun"),
    ("Rohan", "Rohan"),
    ("Vikram", "Vikram"),
    ("Priya", "Priya"),
    ("Ananya", "Ananya"),
    ("Sofia", "Sofia"),
    ("Elena", "Elena"),
    ("Maya", "Maya"),
    ("Chloe", "Chloe"),
    ("Zoe", "Zoe"),
    ("Aria", "Aria"),
    ("Luna", "Luna"),
    ("Camila", "Camila"),
    ("Valeria", "Valeria"),
    ("Isabella", "Isabella"),
    ("Natalie", "Natalie"),
    ("Hannah", "Hannah"),
    ("Grace", "Grace"),
    ("Claire", "Claire"),
    ("Audrey", "Audrey"),
    ("Nora", "Nora"),
    ("Stella", "Stella"),
    ("Hazel", "Hazel"),
    ("Violet", "Violet"),
    ("Savannah", "Savannah"),
    ("Brooklyn", "Brooklyn"),
    ("Skylar", "Skylar"),
    ("Naomi", "Naomi"),
    ("Ruby", "Ruby"),
    ("Eva", "Eva"),
    ("Alice", "Alice"),
    ("Madeline", "Madeline"),
    ("Clara", "Clara"),
    ("Freya", "Freya"),
    ("Astrid", "Astrid"),
    ("Ingrid", "Ingrid"),
    ("Soren", "Soren"),
    ("Lukas", "Lukas"),
    ("Felix", "Felix"),
    ("Julian", "Julian"),
    ("Adrian", "Adrian"),
    ("Damian", "Damian"),
    ("Xavier", "Xavier"),
    ("Dominic", "Dominic"),
    ("Nathan", "Nathan"),
    ("Ryan", "Ryan"),
    ("Kevin", "Kevin"),
    ("Jason", "Jason"),
    ("Justin", "Justin"),
    ("Brandon", "Brandon"),
    ("Tyler", "Tyler"),
    ("Austin", "Austin"),
    ("Dylan", "Dylan"),
    ("Zachary", "Zachary"),
    ("Caleb", "Caleb"),
    ("Gavin", "Gavin"),
    ("Owen", "Owen"),
    ("Wyatt", "Wyatt"),
    ("Luke", "Luke"),
    ("Jack", "Jack"),
    ("Levi", "Levi"),
    ("Isaac", "Isaac"),
    ("Gabriel", "Gabriel"),
    ("Anthony", "Anthony"),
    ("Christian", "Christian"),
    ("Jonathan", "Jonathan"),
    ("Connor", "Connor"),
    ("Landon", "Landon"),
    ("Colton", "Colton"),
    ("Hunter", "Hunter"),
    ("Eli", "Eli"),
    ("Aaron", "Aaron"),
    ("Charles", "Charles"),
    ("Thomas", "Thomas"),
    ("Nicholas", "Nicholas"),
    ("Patrick", "Patrick"),
    ("Sean", "Sean"),
    ("Brian", "Brian"),
    ("Eric", "Eric"),
    ("Steven", "Steven"),
    ("Timothy", "Timothy"),
    ("Richard", "Richard"),
    ("Jeffrey", "Jeffrey"),
    ("Scott", "Scott"),
    ("Derek", "Derek"),
    ("Trevor", "Trevor"),
    ("Garrett", "Garrett"),
    ("Spencer", "Spencer"),
    ("Mitchell", "Mitchell"),
    ("Brett", "Brett"),
    ("Cory", "Cory"),
    ("Shane", "Shane"),
    ("Dustin", "Dustin"),
    ("Cody", "Cody"),
    ("Jesse", "Jesse"),
    ("Jared", "Jared"),
    ("Kyle", "Kyle"),
    ("Blake", "Blake"),
    ("Grant", "Grant"),
    ("Cole", "Cole"),
    ("Chase", "Chase"),
    ("Bryce", "Bryce"),
    ("Devin", "Devin"),
    ("Tanner", "Tanner"),
    ("Tristan", "Tristan"),
    ("Carson", "Carson"),
    ("Cooper", "Cooper"),
    ("Hudson", "Hudson"),
    ("Kai", "Kai"),
    ("Zane", "Zane"),
    ("Max", "Max"),
    ("Leo", "Leo"),
    ("Theo", "Theo"),
    ("Milo", "Milo"),
    ("Finn", "Finn"),
    ("Ezra", "Ezra"),
    ("Luca", "Luca"),
    ("Nico", "Nico"),
    ("Enzo", "Enzo"),
    ("Hugo", "Hugo"),
    ("Otto", "Otto"),
    ("Axel", "Axel"),
    ("Cruz", "Cruz"),
    ("Lando", "Lando"),
    ("Oscar", "Oscar"),
    ("Senna", "Senna"),
    ("Alonso", "Alonso"),
    ("Hamilton", "Hamilton"),
    ("Norris", "Norris"),
    ("Russell", "Russell"),
    ("Piastri", "Piastri"),
    ("Sainz", "Sainz"),
    ("Tsunoda", "Tsunoda"),
    ("Gasly", "Gasly"),
    ("Albon", "Albon"),
]

VTX_CHANNELS: List[Tuple[str, str]] = (
    [(f"Raceband {c}", f"Raceband {ONES[c]}") for c in range(1, 9)]
    + [(f"Fatshark {c}", f"Fatshark {ONES[c]}") for c in range(1, 9)]
    + [(f"Boscam A {c}", f"Boscam A {ONES[c]}") for c in range(1, 9)]
    + [(f"Boscam B {c}", f"Boscam B {ONES[c]}") for c in range(1, 9)]
    + [(f"Boscam E {c}", f"Boscam E {ONES[c]}") for c in [1, 2, 3, 5, 6, 7]]
    + [(f"I M D 6 {c}", f"I M D six {ONES[c]}") for c in range(1, 7)]
)

ALL_FPV_FREQS_MHZ: List[int] = sorted(
    set(
        [5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917]
        + [5740, 5760, 5780, 5800, 5820, 5840, 5860, 5880]
        + [5865, 5845, 5825, 5805, 5785, 5765, 5745, 5725]
        + [5733, 5752, 5771, 5790, 5809, 5828, 5847, 5866]
        + [5705, 5685, 5665, 5885, 5905, 5925]
    )
)


def sanitize_csv_text(text: str) -> str:
    """Ensure clean single-line text without pipe delimiters or double quotes."""
    t = text.replace("|", " ").replace('"', "").replace("\r", " ").replace("\n", " ")
    t = re.sub(r"\s+", " ", t).strip()
    return t


def clean_general_sentence(raw: str) -> str:
    t = html.unescape(raw)
    t = re.sub(r"<[^>]+>", " ", t)
    # Expand abbreviations so OmniVoice and espeak-ng read identical words
    t = re.sub(r"\betc\.", "et cetera.", t)
    t = re.sub(r"\bMr\.", "Mister", t)
    t = re.sub(r"\bMrs\.", "Missus", t)
    t = re.sub(r"\bDr\.", "Doctor", t)
    t = re.sub(r"\bSt\.", "Saint", t)
    t = re.sub(r"\bJr\.", "Junior", t)
    t = re.sub(r"\bSr\.", "Senior", t)
    t = re.sub(r"(?i)\b'em\b", "them", t)
    t = t.replace("--", ", ").replace("—", ", ").replace("–", ", ")
    t = t.replace('"', "").replace("|", " ")
    t = re.sub(r"\s+", " ", t).strip()
    return t


def parse_harvard(path: Path) -> List[str]:
    if not path.exists():
        return []
    raw = path.read_text(encoding="utf-8", errors="ignore")
    matches = re.findall(r"<li>(.*?)</li>", raw, flags=re.IGNORECASE | re.DOTALL)
    out: List[str] = []
    for m in matches:
        s = clean_general_sentence(m)
        if len(s) >= 12 and not re.search(r"\d", s):
            if s[-1] not in ".!?":
                s += "."
            out.append(s)
    return out


def parse_cmu_arctic(path: Path) -> List[str]:
    if not path.exists():
        return []
    out: List[str] = []
    for line in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        m = re.match(r'^\(\s*\S+\s+"(.*)"\s*\)\s*$', line.strip())
        if not m:
            continue
        s = clean_general_sentence(m.group(1))
        if 12 <= len(s) <= 170 and not re.search(r"\d", s):
            if s[-1] not in ".!?":
                s += "."
            out.append(s)
    return out


def build_all_entries(
    corpora_dir: Path,
    seed: int = 2026,
    id_prefix: str = "fola",
) -> List[Dict[str, object]]:
    rng = random.Random(seed)
    entries: List[Dict[str, object]] = []

    def add(category: str, piper_text: str, teacher_text: str, seed_offset: int = 0) -> None:
        pt = sanitize_csv_text(piper_text)
        tt = sanitize_csv_text(teacher_text)
        if tt and tt[-1] not in ".!?":
            tt += "."
        entries.append(
            {
                "category": category,
                "seed_offset": seed_offset,
                "piper_text": pt,
                "teacher_text": tt,
            }
        )

    pilot_idx = 0

    def next_pilot() -> Tuple[str, str]:
        nonlocal pilot_idx
        p = PILOTS[pilot_idx % len(PILOTS)]
        pilot_idx += 1
        return p

    # =========================================================================
    # PILLAR 1: Exhaustive Lap Time & Split Number Callouts (~2,050 clips)
    # =========================================================================

    # 1A. Every integer second 3..99 x 2 (194 clips)
    for rep in range(2):
        for sec in range(3, 100):
            p_disp, p_spok = next_pilot()
            add(
                "lap_integer",
                f"{p_disp}, {sec}",
                f"{p_spok}, {int_to_words(sec)}.",
                seed_offset=rep,
            )

    # 1B. Every .01 .. .09 ("point zero X") across 40 integer bases (360 clips)
    zero_hund_bases = list(range(5, 37)) + [38, 41, 44, 48, 52, 57, 63, 74]
    for base in zero_hund_bases:
        for d in range(1, 10):
            p_disp, p_spok = next_pilot()
            add(
                "lap_point_zero",
                f"{p_disp}, {base} point zero {d}",
                f"{p_spok}, {int_to_words(base)} point zero {ONES[d]}.",
            )

    # 1C. Every .1 .. .9 tenth across 50 integer bases (450 clips)
    tenth_bases = list(range(4, 46)) + [48, 51, 55, 60, 66, 72, 85, 93]
    for base in tenth_bases:
        for d in range(1, 10):
            p_disp, p_spok = next_pilot()
            add(
                "lap_tenth",
                f"{p_disp}, {base}.{d}",
                f"{p_spok}, {int_to_words(base)} point {ONES[d]}.",
            )

    # 1D. All 81 two-digit decimals (.11..19, .21..29, ..., .91..99) x 10 integer bases (810 clips)
    # Ensures every single digit-to-digit transition occurs >= 10 times with diverse integer prefixes.
    realistic_bases = (
        list(range(6, 32)) * 30
        + list(range(32, 65)) * 5
        + [68, 71, 75, 79, 82, 86, 90, 94, 98] * 3
    )
    rng.shuffle(realistic_bases)
    b_cursor = 0
    for rep in range(10):
        for d1 in range(1, 10):
            for d2 in range(1, 10):
                base = realistic_bases[b_cursor % len(realistic_bases)]
                b_cursor += 1
                p_disp, p_spok = next_pilot()
                add(
                    "lap_hundredth",
                    f"{p_disp}, {base}.{d1}{d2}",
                    f"{p_spok}, {int_to_words(base)} point {ONES[d1]} {ONES[d2]}.",
                    seed_offset=rep,
                )

    # 1E. Combined "<Pilot>, <LapTime>, last lap" callouts (240 clips)
    for i in range(240):
        p_disp, p_spok = next_pilot()
        base = rng.choice(list(range(7, 36)) + [39, 43, 47, 54])
        mode = i % 4
        if mode == 0:
            add(
                "lap_last_lap",
                f"{p_disp}, {base}, last lap",
                f"{p_spok}, {int_to_words(base)}, last lap.",
            )
        elif mode == 1:
            d = (i % 9) + 1
            add(
                "lap_last_lap",
                f"{p_disp}, {base}.{d}, last lap",
                f"{p_spok}, {int_to_words(base)} point {ONES[d]}, last lap.",
            )
        elif mode == 2:
            d = (i % 9) + 1
            add(
                "lap_last_lap",
                f"{p_disp}, {base} point zero {d}, last lap",
                f"{p_spok}, {int_to_words(base)} point zero {ONES[d]}, last lap.",
            )
        else:
            d1 = rng.randint(1, 9)
            d2 = rng.randint(1, 9)
            add(
                "lap_last_lap",
                f"{p_disp}, {base}.{d1}{d2}, last lap",
                f"{p_spok}, {int_to_words(base)} point {ONES[d1]} {ONES[d2]}, last lap.",
            )

    # =========================================================================
    # PILLAR 2: Pilot Callsigns, Start-Gate Solo Calls & Race Outcomes (~660 clips)
    # =========================================================================

    # 2A. Solo pilot name start-gate crossing calls for every pilot in PILOTS (~245 clips)
    for p_disp, p_spok in PILOTS:
        add("pilot_solo", p_disp, f"{p_spok}.")

    # 2B. Holeshot, Last Lap, Finished, ordinal Finishes (1st..8th), Out, & Champion (~415 clips)
    for idx, (p_disp, p_spok) in enumerate(PILOTS):
        kind = idx % 6
        if kind == 0:
            add("pilot_event", f"Holeshot {p_disp}", f"Holeshot {p_spok}.")
        elif kind == 1:
            add("pilot_event", f"{p_disp}, last lap", f"{p_spok}, last lap.")
        elif kind == 2:
            add("pilot_event", f"{p_disp} finished", f"{p_spok} finished.")
        elif kind == 3:
            add("pilot_event", f"{p_disp} is out", f"{p_spok} is out.")
        elif kind == 4:
            add("pilot_event", f"{p_disp} wins the tournament!", f"{p_spok} wins the tournament!")
        else:
            add(
                "pilot_event",
                f"Tournament complete. First place, {p_disp}.",
                f"Tournament complete. First place, {p_spok}.",
            )

    # Dense ordinal finish coverage (1st through 8th across 160 clips = 20 per position)
    for pos in range(1, 9):
        ord_short, ord_word = ORDINALS[pos]
        for _ in range(22):
            p_disp, p_spok = next_pilot()
            add(
                "pilot_ordinal_finish",
                f"{p_disp} finishes {ord_short}",
                f"{p_spok} finishes {ord_word}.",
            )

    # =========================================================================
    # PILLAR 3: SlapRF Race Control, Brackets, Flight Line, VTX & System (~1,020 clips)
    # =========================================================================

    fixed_alerts = [
        ("Announcer on", "Announcer on."),
        ("Announcer off", "Announcer off."),
        ("Pilots, arm your quads", "Pilots, arm your quads."),
        ("Pilots, arm your quads.", "Pilots, arm your quads."),
        ("Time expired, finish your lap and land", "Time expired, finish your lap and land."),
        ("Time expired, finish your lap and land.", "Time expired, finish your lap and land."),
        ("Heat complete", "Heat complete."),
        ("Time expired, land safely", "Time expired, land safely."),
        ("Race complete, land safely", "Race complete, land safely."),
        ("Emergency stop! Land immediately!", "Emergency stop! Land immediately!"),
        ("Emergency stop, land immediately.", "Emergency stop, land immediately."),
        ("Race paused. Stand by.", "Race paused. Stand by."),
        ("All pilots finished, land and disarm.", "All pilots finished, land and disarm."),
        ("Heat paused. Pilots hold or disarm.", "Heat paused. Pilots hold or disarm."),
        ("Heat finished, land and disarm.", "Heat finished, land and disarm."),
        ("Timing system connected", "Timing system connected."),
        ("Timing system disconnected", "Timing system disconnected."),
        ("Lap timing announcements on", "Lap timing announcements on."),
        ("Lap timing announcements off", "Lap timing announcements off."),
        ("I am a member!", "I am a member!"),
        ("Who crashed now...?", "Who crashed now?"),
        ("Is the track clear?", "Is the track clear?"),
        ("The geese don't even flinch anymore.", "The geese don't even flinch anymore."),
        ("Those geese have more track time than we do.", "Those geese have more track time than we do."),
    ]
    for rep in range(3):
        for pt, tt in fixed_alerts:
            add("system_alert", pt, tt, seed_offset=rep)

    # Countdown prompts ("In less than 1" .. "In less than 15", with extra emphasis on 3, 5, 10)
    for sec in list(range(1, 16)) + [3, 5, 5, 10, 10]:
        add(
            "countdown",
            f"In less than {sec}",
            f"In less than {int_to_words(sec)}.",
            seed_offset=sec,
        )

    # Pack saved announcements (1..25 laps across Pack / Session names)
    for laps in range(1, 26):
        pack_num = (laps % 12) + 1
        noun = "lap" if laps == 1 else "laps"
        label_kind = "Pack" if laps % 3 != 0 else "Session"
        add(
            "pack_saved",
            f"Pack saved, {laps} {noun}. {label_kind} {pack_num} armed",
            f"Pack saved, {int_to_words(laps)} {noun}. {label_kind} {int_to_words(pack_num)} armed.",
        )

    # Build exhaustive spoken heat labels matching formatSpokenHeatLabel() in announcer.ts
    heat_labels: List[Tuple[str, str]] = []
    for r in range(1, 7):
        for h in range(1, 9):
            heat_labels.append(
                (f"Qualifying Round {r}, Heat {h}", f"Qualifying Round {int_to_words(r)}, Heat {int_to_words(h)}")
            )
    for h in range(1, 13):
        heat_labels.append((f"Open Qualifier, Heat {h}", f"Open Qualifier, Heat {int_to_words(h)}"))
        heat_labels.append((f"Zippy Q, Heat {h}", f"Zippy Q, Heat {int_to_words(h)}"))
    for r in range(1, 6):
        for h in range(1, 5):
            heat_labels.append(
                (f"Winners Round {r}, Heat {h}", f"Winners Round {int_to_words(r)}, Heat {int_to_words(h)}")
            )
            heat_labels.append(
                (f"Redemption Round {r}, Heat {h}", f"Redemption Round {int_to_words(r)}, Heat {int_to_words(h)}")
            )
    for h in range(1, 5):
        heat_labels.append((f"Quarterfinal, Heat {h}", f"Quarterfinal, Heat {int_to_words(h)}"))
        heat_labels.append((f"Semifinal, Heat {h}", f"Semifinal, Heat {int_to_words(h)}"))
    heat_labels.append(("Quarterfinal", "Quarterfinal"))
    heat_labels.append(("Semifinal", "Semifinal"))
    heat_labels.append(("Grand Final", "Grand Final"))
    for h in range(2, 6):
        heat_labels.append((f"Grand Final, Heat {h}", f"Grand Final, Heat {int_to_words(h)}"))
    for h in range(1, 9):
        heat_labels.append((f"Chase the Ace, Heat {h}", f"Chase the Ace, Heat {int_to_words(h)}"))
    for div in ["A", "B", "C", "D", "E", "F", "G", "H"]:
        heat_labels.append((f"{div} Main", f"{div} Main"))
        for h in range(2, 4):
            heat_labels.append((f"{div} Main, Heat {h}", f"{div} Main, Heat {int_to_words(h)}"))
    for r in range(1, 5):
        for h in range(1, 5):
            heat_labels.append((f"Round {r}, Heat {h}", f"Round {int_to_words(r)}, Heat {int_to_words(h)}"))

    # Flight line calls across all heat_labels (~200+ clips)
    ch_cursor = 0
    for h_disp, h_spok in heat_labels:
        seat_count = rng.choice([2, 3, 4, 4, 4, 6])
        p_parts: List[str] = []
        t_parts: List[str] = []
        for _ in range(seat_count):
            p_disp, p_spok = next_pilot()
            ch_disp, ch_spok = VTX_CHANNELS[ch_cursor % len(VTX_CHANNELS)]
            ch_cursor += 1
            p_parts.append(f"{p_disp} on {ch_disp}")
            t_parts.append(f"{p_spok} on {ch_spok}")
        add(
            "flight_line",
            f"Flight line call for {h_disp}. {', '.join(p_parts)}.",
            f"Flight line call for {h_spok}. {', '.join(t_parts)}.",
        )

    # VTX channel switch calls (140 clips covering every band & channel multiple times)
    for i in range(140):
        count = rng.choice([1, 2, 2, 3])
        p_parts = []
        t_parts = []
        for _ in range(count):
            p_disp, p_spok = next_pilot()
            ch_disp, ch_spok = VTX_CHANNELS[ch_cursor % len(VTX_CHANNELS)]
            ch_cursor += 1
            p_parts.append(f"{p_disp}, switch to {ch_disp}")
            t_parts.append(f"{p_spok}, switch to {ch_spok}")
        add(
            "vtx_switch",
            f"Attention pilots. {'. '.join(p_parts)}.",
            f"Attention pilots. {'. '.join(t_parts)}.",
        )

    # Live on track calls (80 clips)
    for _ in range(80):
        count = rng.choice([2, 3, 4, 4, 5, 6])
        chosen = [next_pilot() for _ in range(count)]
        add(
            "live_on_track",
            f"Live on track: {', '.join(p[0] for p in chosen)}.",
            f"Live on track: {', '.join(p[1] for p in chosen)}.",
        )

    # Frequencies, gates, splits & RF telemetry callouts (~150 clips)
    for idx, mhz in enumerate(ALL_FPV_FREQS_MHZ):
        p_disp, p_spok = next_pilot()
        ch_disp, ch_spok = VTX_CHANNELS[idx % len(VTX_CHANNELS)]
        add(
            "rf_frequency",
            f"{p_disp} assigned to {ch_disp} at {mhz} megahertz.",
            f"{p_spok} assigned to {ch_spok} at {int_to_words(mhz)} megahertz.",
        )
        gate_n = (idx % 6) + 1
        add(
            "rf_frequency",
            f"Gate {gate_n} locked onto {mhz} megahertz.",
            f"Gate {int_to_words(gate_n)} locked onto {int_to_words(mhz)} megahertz.",
        )

    for i in range(80):
        p_disp, p_spok = next_pilot()
        gate_n = (i % 6) + 1
        sec = rng.randint(2, 18)
        d1 = rng.randint(1, 9)
        d2 = rng.randint(1, 9)
        if i % 3 == 0:
            add(
                "race_stats",
                f"Fastest lap by {p_disp}, {sec}.{d1}{d2} seconds.",
                f"Fastest lap by {p_spok}, {int_to_words(sec)} point {ONES[d1]} {ONES[d2]} seconds.",
            )
        elif i % 3 == 1:
            tot = sec * 3 + rng.randint(1, 4)
            add(
                "race_stats",
                f"Top 3 consecutive laps for {p_disp}, {tot}.{d1} seconds.",
                f"Top three consecutive laps for {p_spok}, {int_to_words(tot)} point {ONES[d1]} seconds.",
            )
        else:
            add(
                "race_stats",
                f"{p_disp} split at Gate {gate_n}, {sec} point zero {d2}.",
                f"{p_spok} split at Gate {int_to_words(gate_n)}, {int_to_words(sec)} point zero {ONES[d2]}.",
            )

    # =========================================================================
    # PILLAR 4: Studio Phonetically Balanced General English (~1,950 clips)
    # =========================================================================

    harvard = parse_harvard(corpora_dir / "harvard.html")
    arctic = parse_cmu_arctic(corpora_dir / "cmuarctic.data")

    seen_general = set()
    for s in harvard:
        key = s.lower()
        if key not in seen_general:
            seen_general.add(key)
            add("general_harvard", s, s)

    for s in arctic:
        key = s.lower()
        if key not in seen_general:
            seen_general.add(key)
            add("general_arctic", s, s)

    # Rich spoken cardinal, ordinal, and conversational timing/general sentences (120 clips)
    general_number_templates = [
        (
            "Welcome to Slap R F. Your timing network is online and ready to race.",
            "Welcome to Slap R F. Your timing network is online and ready to race.",
        ),
        (
            "All timers are synchronized with sub millisecond precision across the course.",
            "All timers are synchronized with sub millisecond precision across the course.",
        ),
        (
            "Please verify your video transmitter power level before plugging in on the flight line.",
            "Please verify your video transmitter power level before plugging in on the flight line.",
        ),
        (
            "Keep the pit lane clear while quads are armed on the start grid.",
            "Keep the pit lane clear while quads are armed on the start grid.",
        ),
        (
            "Spotters ready, pilots thumbs on sticks, stand by for the start tone.",
            "Spotters ready, pilots thumbs on sticks, stand by for the start tone.",
        ),
        (
            "Check your channel assignment on the leaderboard before powering up your quad.",
            "Check your channel assignment on the leaderboard before powering up your quad.",
        ),
        (
            "Results are provisional until the race director confirms the heat.",
            "Results are provisional until the race director confirms the heat.",
        ),
        (
            "Top two pilots from each semifinal advance to the Grand Final.",
            "Top two pilots from each semifinal advance to the Grand Final.",
        ),
        (
            "First pilot to win two heats in the final claims the championship.",
            "First pilot to win two heats in the final claims the championship.",
        ),
        (
            "Signal calibration is complete. Cross the start gate to begin your practice pack.",
            "Signal calibration is complete. Cross the start gate to begin your practice pack.",
        ),
    ]
    for pt, tt in general_number_templates:
        add("general_slaprf", pt, tt)

    for i in range(110):
        n_big = 100 + (i * 8)
        mins = (i % 5) + 1
        secs = (i * 7 + 13) % 59 + 1
        pct = (i * 9 + 11) % 99 + 1
        if i % 3 == 0:
            add(
                "general_numbers",
                f"Heat duration is {mins} minutes and {secs} seconds.",
                f"Heat duration is {int_to_words(mins)} minutes and {int_to_words(secs)} seconds.",
            )
        elif i % 3 == 1:
            add(
                "general_numbers",
                f"Telemetry link quality is at {pct} percent with {n_big} packets received.",
                f"Telemetry link quality is at {int_to_words(pct)} percent with {int_to_words(n_big)} packets received.",
            )
        else:
            p_disp, p_spok = next_pilot()
            laps_total = (i % 18) + 3
            add(
                "general_numbers",
                f"{p_disp} leads the leaderboard with {laps_total} laps in {mins} minutes {secs} seconds.",
                f"{p_spok} leads the leaderboard with {int_to_words(laps_total)} laps in {int_to_words(mins)} minutes {int_to_words(secs)} seconds.",
            )

    # Assign sequential zero-padded IDs: <prefix>_00001 .. <prefix>_NNNNN
    for idx, item in enumerate(entries, start=1):
        item["id"] = f"{id_prefix}_{idx:05d}"

    return entries


def main() -> None:
    parser = argparse.ArgumentParser(description="Build SlapRF voice distillation dataset corpus")
    parser.add_argument(
        "--corpora-dir",
        type=Path,
        default=Path(os.path.expanduser("~/.cache/slaprf-fola-distill/corpora")),
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path(os.path.expanduser("~/.cache/slaprf-fola-distill/dataset")),
    )
    parser.add_argument("--id-prefix", type=str, default="fola")
    parser.add_argument("--seed", type=int, default=2026)
    args = parser.parse_args()

    args.out_dir.mkdir(parents=True, exist_ok=True)
    entries = build_all_entries(args.corpora_dir, seed=args.seed, id_prefix=args.id_prefix)

    corpus_jsonl = args.out_dir / "corpus.jsonl"
    metadata_csv = args.out_dir / "metadata.csv"

    with corpus_jsonl.open("w", encoding="utf-8") as jf, metadata_csv.open(
        "w", encoding="utf-8", newline="\n"
    ) as cf:
        for item in entries:
            jf.write(json.dumps(item, ensure_ascii=False) + "\n")
            cf.write(f"{item['id']}|{item['piper_text']}\n")

    counts = Counter(str(e["category"]) for e in entries)
    print(f"Wrote {len(entries)} utterances to {args.out_dir}")
    for cat, cnt in sorted(counts.items()):
        print(f"  {cat:24s}: {cnt:5d}")


if __name__ == "__main__":
    main()
