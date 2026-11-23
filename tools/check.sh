#!/usr/bin/env bash
# Controle zonder beeld: scripts, gebouw, rooktest, looproute van zolder naar uitgang,
# het verhaal, kasten (stilzitten, gluren, radar, schuifelen), botsing van alle meubels en gevels,
# en hoe hard het monster rent. Hartslag voordat je het monster hoort, deuren die het monster
# dicht laat of openramt, gluren, open ramen en lampen die aanspringen.
# Het benoembord in 103 en 104 en zitten op een stoel.
# Ook de VR-besturing (zonder bril, met --vrsim).
# Gebruik: bash tools/check.sh   (een andere Godot: GODOT=/pad/naar/godot bash tools/check.sh)
cd "$(dirname "$0")/.."
G=${GODOT:-./tools/godot/Godot_v4.7.2-stable_win64_console.exe}
FAIL=0
$G --headless --path . --import >/dev/null 2>&1
OUT=$(timeout 120 $G --headless --path . -- --test --noteachers 2>&1)
echo "$OUT" | grep -E "^  (ok|FOUT)|RESULTAAT|SCRIPT ERROR|Parse Error|at: .*res://" | head -60
if echo "$OUT" | grep -q "SCRIPT ERROR\|Parse Error"; then echo "CHECK: scriptfouten"; FAIL=1; fi
echo "$OUT" | grep -q "RESULTAAT: GOED" || { echo "CHECK: rooktest niet goed"; FAIL=1; }
ROUTE=$(timeout 400 $G --headless --path . -- --routetest --noteachers 2>&1)
echo "$ROUTE" | grep -E "ROUTE: (pad|AANGEKOMEN|VASTGELOPEN|geen|sleutel)"
echo "$ROUTE" | grep -q "ontsnapt ja" || { echo "CHECK: route niet gehaald"; FAIL=1; }
STORY=$(timeout 300 $G --headless --path . -- --storytest 2>&1)
echo "$STORY" | grep -E "^  (ok|FOUT)|VERHAAL|SCRIPT ERROR"
echo "$STORY" | grep -q "VERHAAL: GOED" || { echo "CHECK: verhaaltest niet goed"; FAIL=1; }
KAST=$(timeout 300 $G --headless --path . -- --closettest 2>&1)
echo "$KAST" | grep -E "^  (ok|FOUT)|KAST|SCRIPT ERROR"
echo "$KAST" | grep -q "KAST: GOED" || { echo "CHECK: kastentest niet goed"; FAIL=1; }
POORT=$(timeout 200 $G --headless --path . -- --gatetest 2>&1)
echo "$POORT" | grep -E "^  (ok|FOUT)|POORT|SCRIPT ERROR"
echo "$POORT" | grep -q "POORT: GOED" || { echo "CHECK: poorttest niet goed"; FAIL=1; }
VERK=$(timeout 200 $G --headless --path . -- --verkennen --exploretest 2>&1)
echo "$VERK" | grep -E "VERKENNEN|SCRIPT ERROR"
echo "$VERK" | grep -q "VERKENNEN: GOED" || { echo "CHECK: verkentest niet goed"; FAIL=1; }
BOTS=$(timeout 200 $G --headless --path . -- --collisioncheck --noteachers 2>&1)
echo "$BOTS" | grep -E "DOORLOOPBAAR|BOTSING|SCRIPT ERROR"
echo "$BOTS" | grep -q "BOTSING: [0-9]* nagelopen, 0 zonder" || { echo "CHECK: botsingstest niet goed"; FAIL=1; }
MON=$(timeout 300 $G --headless --path . -- --monstertest 2>&1)
echo "$MON" | grep -E "^  (ok|FOUT)|MONSTER|SCRIPT ERROR"
echo "$MON" | grep -q "MONSTER: GOED" || { echo "CHECK: monstertest niet goed"; FAIL=1; }
JACHT=$(timeout 200 $G --headless --path . -- --chasetest 2>&1)
echo "$JACHT" | grep -E "JACHT|SCRIPT ERROR"
echo "$JACHT" | grep -q "JACHT: GOED" || { echo "CHECK: jachttest niet goed"; FAIL=1; }
BORD=$(timeout 200 $G --headless --path . -- --boardtest --noteachers 2>&1)
echo "$BORD" | grep -E "^  (ok|FOUT)|^BORD: |SCRIPT ERROR"
echo "$BORD" | grep -q "BORD: GOED" || { echo "CHECK: bordtest niet goed"; FAIL=1; }
VRT=$(timeout 300 $G --headless --path . -- --vrsim --vrtest --noteachers 2>&1)
echo "$VRT" | grep -E "^  (ok|FOUT)|^VR: |SCRIPT ERROR"
echo "$VRT" | grep -q "VR: GOED" || { echo "CHECK: VR-test niet goed"; FAIL=1; }
[ $FAIL -eq 0 ] && echo "CHECK: goed"
exit $FAIL
