chrome.runtime.sendMessage({ type: "READY" });

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    switch (request.type) {
        case "COURSE_DATA": debugTimetable(request); break;
        case "CLOSE_ALL": closeTab(); break;
    }

    sendResponse(0);

})

function closeTab() { window.close(); }


function debugTimetable(request) {
    console.log(`[Timetables] Received course data: ${request.courseData}`);

    function estimateIndent(obj) {
        let maxDepth = 0;

        function walk(value, depth = 0) {
            if (typeof value === "object" && value !== null) {
                maxDepth = Math.max(maxDepth, depth);
                for (const v of Object.values(value)) {
                    walk(v, depth + 1);
                }
            }
        }

        walk(obj);
        return maxDepth >= 4 ? 4 : 2;
    }

    const res = document.querySelector("#debug");
    const indent = estimateIndent(request.courseData);
    res.disabled = false;
    res.value = JSON.stringify(request.courseData, null, indent);
    res.disabled = true;
    const styles = {
        width: "100%",
        height: "100%",
        resize: "none",
        display: "block"
    }
    Object.assign(res.style, styles);

    generateTimetable(request.courseData);
}

function generateTimetable(data) {
    //#* Data structure
    // data.selections:
    //     codes: []
    //     campuses: []
    // data.data:
    //     [courseName]:
    //         [campus]:
    //             [classType]:
    //                 [classNumber]: {}

    //#! Step 1: Merge codes and campuses into code: campus
    const selectedCampuses = data.selections.codes.reduce((acc, code, idx) => {
        acc[code] = data.selections.campuses[idx];
        return acc;
    }, {});


    //#! Step 2: Remove all classes from non-selected campuses
    Object.entries(selectedCampuses).forEach(([code, campus]) => {
        const allCampuses = Object.keys(data.data[code]);
        allCampuses.forEach(c => c !== campus ? delete data.data[code][c] : null);
    });


    //#! Step 3: Remove unnecessary campus key entry
    Object.entries(selectedCampuses).forEach(([code, campus]) => {
        //#@ If there are no classes in the selected campus, throw an error
        if (Object.keys(data.data[code]).length === 0) {
            throw new Error(`[Timetables] No classes found for ${code} ${campus}`);
        }

        //#@ Remove unnecessary key
        Object.entries(data.data[code]).forEach(([campus, classes]) => {
            data.data[code] = classes;
        });
    })

    //#* New data structure
    // data.selections:
    //     codes: []
    //     campuses: []
    // data.data:
    //     [courseName]:
    //         [classType]:
    //             [classNumber]: {}

    //#* Class data structure
    // [classNumber]: {
    //     totalSize: string
    //     available: string
    //     percentage: string
    //     rows: [{
    //         date: string - "D Mon - D Mon"
    //         day: string
    //         time: string - "H:MM AMPM - H:MM AMPM"
    //         location: string
    //         instructor: string
    //     }]
    // }

    //#! Step 4: Convert date to array of days since Jan 1, time to a start and end hour component, and the day to a number
    Object.entries(data.data).forEach(([courseName, classes]) => {
        Object.entries(classes).forEach(([classType, classes]) => {
            Object.entries(classes).forEach(([classNumber, classData]) => {
                classData.rows.forEach(row => {
                    //#@ Get start and end times
                    const [startTime, endTime] = row.time.split("-").map(t => t.trim());
                    const [startHour, startMin]
                        = startTime.includes(":") ?
                            startTime.split(":").map(t => t.trim()) :
                            [startTime, "00"];
                    const [endHour, endMin]
                        = endTime.includes(":") ?
                            endTime.split(":").map(t => t.trim()) :
                            [endTime, "00"];

                    numStartHour = Number(startHour.toLowerCase().replace("pm", "").replace("am", ""));
                    numEndHour = Number(endHour.toLowerCase().replace("pm", "").replace("am", ""));

                    //#@ Account for PM/AM
                    if (String(startTime.toLowerCase() || "").includes("pm") && numStartHour < 12)
                        numStartHour += 12;
                    if (String(endTime.toLowerCase() || "").includes("pm") && numEndHour < 12)
                        numEndHour += 12;

                    //#@ Add new components
                    row.start = numStartHour;
                    row.end = numEndHour;
                    //#@ Remove old component
                    delete row.time;



                    //#@ Get start and end dates
                    const [startDate, endDate] = row.date.split("-").map(d => d.trim());
                    const [startDay, startMonth] = startDate.split(" ").map(d => d.trim());
                    const [endDay, endMonth] = endDate.split(" ").map(d => d.trim());

                    //#@ Convert to days since Jan 1
                    const monthConversions = {
                        "Jan": 0, "Feb": 1, "Mar": 2,
                        "Apr": 3, "May": 4, "Jun": 5,
                        "Jul": 6, "Aug": 7, "Sep": 8,
                        "Oct": 9, "Nov": 10, "Dec": 11
                    };

                    const startMonthNum = monthConversions[startMonth];
                    const endMonthNum = monthConversions[endMonth];

                    const currentYear = new Date().getFullYear();

                    const fullStartDate = new Date(currentYear, startMonthNum, Number(startDay));
                    const fullEndDate = new Date(currentYear, endMonthNum, Number(endDay));
                    const jan1 = new Date(currentYear, 0, 1);

                    const startSince = fullStartDate.getTime() - jan1.getTime();
                    const endSince = fullEndDate.getTime() - jan1.getTime();


                    //#@ Create array of all days inbetween startSince and endSince
                    const days = [];
                    const startSinceDay = Math.floor(startSince / (1000 * 60 * 60 * 24));
                    const endSinceDay = Math.floor(endSince / (1000 * 60 * 60 * 24));
                    for (let i = startSinceDay; i <= endSinceDay; i++) {
                        days.push(i);
                    }

                    //#@ Add new component
                    row.dates = days;
                    //#@ Remove old component
                    delete row.date;


                    //#@ Convert day to number
                    const dayConversions = {
                        "Monday": 0, "Tuesday": 1, "Wednesday": 2,
                        "Thursday": 3, "Friday": 4, "Saturday": 5, "Sunday": 6
                    };
                    row.day = dayConversions[row.day];
                });
            });
        });
    });


    //#! Step 5: Generate all valid timetables, taking into account
    //         - Day of week
    //         - Time of day
    //         - Date range
    const timetables = generateCombinations(normalizeClasses(data))
        .map(makeVisible)
        .sort((a, b) => {
            if (a.score.days !== b.score.days)
                return a.score.days - b.score.days;

            if (a.score.earliest !== b.score.earliest)
                return b.score.earliest - a.score.earliest;

            return a.score.latest - b.score.latest;
        });


    // // Debug
    // console.log(`[Timetables] Generated valid timetables:`, timetables);

    //#! Step 6: Display
    displayTimetables(timetables);
}


/**
 * Normalize new data into legacy-compatible structure.
 *
 * {
 *   [course]: {
 *     [classType]: [
 *       [ { d, s, e, dates }, ... ], // option (classNumber)
 *       ...
 *     ]
 *   }
 * }
 */
function normalizeClasses(data) {
    const classes = {};

    for (const [course, classTypes] of Object.entries(data.data)) {
        classes[course] = {};

        for (const [classType, classNumbers] of Object.entries(classTypes)) {
            classes[course][classType] = [];

            for (const [classNumber, classData] of Object.entries(classNumbers)) {
                let available = classData.available;
                if (!available) continue;

                available = Number(available);
                if (available <= 0) continue;

                classes[course][classType].push(
                    classData.rows.map(r => ({
                        d: r.day,
                        s: r.start,
                        e: r.end,
                        dates: r.dates,
                        available: available,
                        totalSize: classData.totalSize,
                        percentage: classData.percentage,
                        classNumber,
                        location: r.location,
                        instructor: r.instructor,
                        campus: r.campus
                    }))
                );
            }
        }
    }

    return classes;
}


/**
 * True if two slots clash in time AND date.
 */
function slotsClash(a, b) {
    if (a.d !== b.d) return false;
    if (!(a.s < b.e && b.s < a.e)) return false;

    // date overlap
    const set = new Set(a.dates);
    return b.dates.some(d => set.has(d));
}


function optionClashes(option, usedSlots) {
    for (const slot of option) {
        for (const used of usedSlots) {
            if (slotsClash(slot, used)) return true;
        }
    }
    return false;
}


/**
 * Generate all valid (non-clashing) timetable combinations.
 *
 * @param {Object} classes - normalized class structure
 * @returns {Array<Object>} valid timetables only
 */
function generateCombinations(classes) {
    const courses = Object.entries(classes);
    const results = [];

    function backtrack(courseIndex, combo, usedSlots) {
        if (courseIndex === courses.length) {
            results.push(structuredClone(combo));
            return;
        }

        const [course, classTypes] = courses[courseIndex];
        combo[course] = {};

        const types = Object.entries(classTypes);

        function chooseType(typeIndex, localSlots) {
            if (typeIndex === types.length) {
                backtrack(courseIndex + 1, combo, localSlots);
                return;
            }

            const [type, options] = types[typeIndex];

            for (const option of options) {
                if (optionClashes(option, localSlots)) continue;

                combo[course][type] = option;
                chooseType(
                    typeIndex + 1,
                    localSlots.concat(option)
                );
                delete combo[course][type];
            }
        }

        chooseType(0, usedSlots);
        delete combo[course];
    }

    backtrack(0, {}, []);
    return results;
}



function makeVisible(combination) {
    const analysis = analyseCombination(combination);

    return {
        score: {
            days: analysis.dayCount,
            earliest: analysis.earliest,
            latest: analysis.latest,
            spanHours: analysis.spanHours,
            contactHours: analysis.contactHours
        },
        days: analysis.daysUsed,
        timetable: combination
    };
}


/**
 * Analyse a single timetable combination.
 *
 * @param {Object} combo - generated combination
 * @returns {Object} metrics used for scoring
 */
function analyseCombination(combo) {
    const days = new Set();
    const hoursByDay = Array(7).fill(null).map(() => ({ start: 24, end: 0 }));
    let contactHours = 0;

    for (const classes of Object.values(combo)) {
        for (const slots of Object.values(classes)) {
            for (const { d, s, e } of slots) {
                days.add(d);

                hoursByDay[d].start = Math.min(hoursByDay[d].start, s);
                hoursByDay[d].end = Math.max(hoursByDay[d].end, e);

                contactHours += e - s;
            }
        }
    }

    let earliest = 24;
    let latest = 0;
    let spanHours = 0;

    for (const { start, end } of hoursByDay) {
        if (end > 0) {
            earliest = Math.min(earliest, start);
            latest = Math.max(latest, end);
            spanHours += end - start;
        }
    }

    return {
        dayCount: days.size,
        earliest,
        latest,
        spanHours,
        contactHours,
        daysUsed: [...days].sort(),
        hoursByDay
    };
}



function displayTimetables(combos) {
    const html = `
<style>
body {
  font-family: system-ui, sans-serif;
  background: #f5f5f5;
  padding: 20px;
}

.controls {
  display: flex;
  gap: 16px;
  align-items: center;
  margin-bottom: 16px;
}

.controls label {
  font-size: 14px;
}

.combo {
  background: white;
  margin-bottom: 40px;
  padding: 16px;
  border-radius: 10px;
  box-shadow: 0 2px 8px rgba(0,0,0,0.12);
}

.grid {
  display: grid;
  grid-template-columns: 60px repeat(5, 1fr);
  gap: 2px;
  margin-top: 12px;
  background: #ccc;
}

.grid > div {
  background: #fff;
  padding: 4px;
  font-size: 12px;
}

.header {
  text-align: center;
  font-weight: bold;
  background: #eee;
}

.time {
  text-align: right;
  padding-right: 6px;
  background: #eee;
}

.block {
  background: #cde5ff;
  border-left: 4px solid #2b6cb0;
  border-radius: 4px;
  padding: 4px;
  font-size: 11px;
  overflow: hidden;
}
</style>

<h1>Timetable Combinations (${combos.length})</h1>

<div class="controls">
  <label>
    Primary sort:
    <select class="sort-priority" data-level="0">
      <option value="days">Least days</option>
      <option value="undays">Most days</option>
      <option value="earliest">Earliest start</option>
      <option value="unearliest">Latest start</option>
      <option value="latest">Latest finish</option>
      <option value="unlatest">Earliest finish</option>
      <option value="span">Least total hours</option>
      <option value="unspan">Most total hours</option>
      <option value="contact">Least contact hours</option>
      <option value="uncontact">Most contact hours</option>
      <option value="available">Most available slots</option>
      <option value="unavailable">Least available slots</option>
    </select>
  </label>

  <label>
    Secondary sort:
    <select class="sort-priority" data-level="1">
      <option value="">None</option>
      <option value="days">Least days</option>
      <option value="undays">Most days</option>
      <option value="earliest">Earliest start</option>
      <option value="unearliest">Latest start</option>
      <option value="latest">Latest finish</option>
      <option value="unlatest">Earliest finish</option>
      <option value="span">Least total hours</option>
      <option value="unspan">Most total hours</option>
      <option value="contact">Least contact hours</option>
      <option value="uncontact">Most contact hours</option>
      <option value="available">Most available slots</option>
      <option value="unavailable">Least available slots</option>
    </select>
  </label>

  <label>
    Tertiary sort:
    <select class="sort-priority" data-level="2">
      <option value="">None</option>
      <option value="days">Least days</option>
      <option value="undays">Most days</option>
      <option value="earliest">Earliest start</option>
      <option value="unearliest">Latest start</option>
      <option value="latest">Latest finish</option>
      <option value="unlatest">Earliest finish</option>
      <option value="span">Least total hours</option>
      <option value="unspan">Most total hours</option>
      <option value="contact">Least contact hours</option>
      <option value="uncontact">Most contact hours</option>
      <option value="available">Most available slots</option>
      <option value="unavailable">Least available slots</option>
    </select>
  </label>

  <label>
    Max days:
    <input type="number" id="maxDays" min="1" max="5" placeholder="Any">
  </label>

  <label>
    Earliest allowed start:
    <input type="number" id="minStart" min="6" max="22" placeholder="Any">
  </label>
</div>

<hr>

<div>
    <button id="prev">Previous</button>
    <button id="next">Next</button>
</div>

<div id="results"></div>

<div>
    <button id="prev">Previous</button>
    <button id="next">Next</button>
</div>
`;

    document.querySelector("body").innerHTML = html;

    const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    const START_HOUR = 6;
    const END_HOUR = 22;

    let RESULTS_OFFSET = 0;
    const RESULTS_AMOUNT = 100;

    const results = document.getElementById('results');
    const maxDaysInput = document.getElementById('maxDays');
    const minStartInput = document.getElementById('minStart');
    const sortSelects = document.querySelectorAll('.sort-priority');

    const prevBtn = document.querySelectorAll('#prev');
    const nextBtn = document.querySelectorAll('#next');

    Array.from(prevBtn).forEach(b => b.onclick = () => {RESULTS_OFFSET -= 1; renderTimetables(combos);});
    Array.from(nextBtn).forEach(b => b.onclick = () => {RESULTS_OFFSET += 1; renderTimetables(combos);});

    function doDisplayButtons() {
        Array.from(prevBtn).forEach(b => b.disabled = RESULTS_OFFSET === 0);
        Array.from(nextBtn).forEach(b => b.disabled = RESULTS_OFFSET * RESULTS_AMOUNT >= combos.length);
    }


    function getSortKeys() {
        return Array.from(sortSelects)
            .map(sel => sel.value)
            .filter(v => v); // remove empty
    }

    function applySort(data) {
        const keys = getSortKeys();
        return [...data].sort((a, b) => {
            for (const key of keys) {
                let dir = 1;
                let k = key;
                if (key.startsWith('un')) {
                    dir = -1;
                    k = key.slice(2);
                }
                if (!(k in a.score)) continue;
                const diff = (a.score[k] - b.score[k]) * dir;
                if (diff !== 0) return diff;
            }
            return 0;
        });
    }

    function buildBlocks(timetable) {
        const blocks = [];
        for (const [code, classes] of Object.entries(timetable)) {
            for (const [type, slots] of Object.entries(classes)) {
                for (const { d, s, e,
                    location, instructor, available, 
                    totalSize, campus, classNumber, dates
                 } of slots) {
                    blocks.push({ 
                        code, 
                        type, 
                        day: d, 
                        start: s, 
                        end: e,
                        location, 
                        instructor, 
                        available, 
                        totalSize, 
                        campus,
                        classNumber,
                        dates
                    });
                }
            }
        }
        return blocks;
    }

    function timetableGridHTML(combo, index) {
        const blocks = buildBlocks(combo.timetable);
        const rows = END_HOUR - START_HOUR + 1;

        return `
            <section class="combo">
                <h2>#${index + 1}</h2>
                <p>
                    <strong>Days:</strong> ${combo.score.days} |
                    <strong>Earliest:</strong> ${combo.score.earliest}:00 |
                    <strong>Latest:</strong> ${combo.score.latest}:00 |
                    <strong>Span hours:</strong> ${combo.score.spanHours} |
                    <strong>Contact hours:</strong> ${combo.score.contactHours}
                </p>

                <div class="grid" style="grid-template-rows: repeat(${rows}, 1fr);">

                    <div></div>

                    ${DAY_NAMES.map((d, i) => `
                        <div class="header" style="grid-column: ${i + 2}; grid-row: 1;">${d}</div>
                    `).join('')}

                    ${Array.from({ length: END_HOUR - START_HOUR }, (_, i) => `
                        <div class="time" style="grid-column: 1; grid-row: ${i + 2};">${START_HOUR + i}:00</div>
                    `).join('')}

                    ${blocks.map(b => `
                        <div class="block" style="grid-column: ${b.day + 2}; grid-row: ${b.start - START_HOUR + 2} / ${b.end - START_HOUR + 2};">
                            <strong>${b.code}, ${b.classNumber}</strong>
                            <br>${b.type}
                            <br>${b.start}:10-${b.end}:00, ${b.date}
                            <br>${b.location}, ${b.campus}
                            <br>${b.available}/${b.totalSize} spaces available
                        </div>
                    `).join('')}

                </div>
            </section>
        `;
    }



    function applyFilters(data, start = RESULTS_OFFSET * RESULTS_AMOUNT, amount = RESULTS_AMOUNT) {
        return data.filter((c, idx) => {
            if (idx < start) return false;
            if (idx >= start + amount) return false;
            if (maxDaysInput.value && c.score.days > +maxDaysInput.value) return false;
            if (minStartInput.value && c.score.earliest < +minStartInput.value) return false;
            return true;
        });
    }

    function renderTimetables(timetables) {
        let data = applyFilters(timetables);
        data = applySort(data);
        results.innerHTML = data.map(timetableGridHTML).join('');
        doDisplayButtons();
    }

    maxDaysInput.onchange = () => renderTimetables(applySort(combos));
    minStartInput.onchange = () => renderTimetables(applySort(combos));
    sortSelects.forEach(sel => sel.onchange = () => renderTimetables(applySort(combos)));

    renderTimetables(applySort(combos));
}