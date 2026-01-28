// Cached course data for use in timetable generation
let allCourseData = {};

function saveStorageItem(name, value) {
    console.log("[Scraper] Saving storage item...", name, value);
    chrome.storage.local.set({[name]: value});
}

async function loadStorageItem(name) {
    console.log("[Scraper] Loading storage item...", name);
    return new Promise(resolve => {
        chrome.storage.local.get(name, item => {
            resolve(item[name]);
        });
    });
}

async function loadInputs() {
    const values = await loadStorageItem("courses");
    if (!values) return;

    values.forEach(value => {
        const courseBase = addCourse();
        const input = courseBase.querySelector("input");
        input.value = value;
        input.name = value;
        fetchCourse(value);
    });
}



function courseToURL(courseName) {
    const slug = courseName
        .toLowerCase()
        .replace(/([a-z]+)(\d+)/, '$1-$2');
    return `https://adelaideuni.edu.au/study/courses/${slug}/`;
}

function addCourse() {
    console.log("[Scraper] Adding course...");
    const base = createElement("div");

    const course = createElement("input", {append: base});
    course.setAttribute("placeholder", "Course Code (eg. COMP1005)");
    course.addEventListener("change", e => {
        course.name = e.target.value;
        fetchCourse(e.target.value);
    });
    course.addEventListener("input", () => {
        const inputs = document.querySelectorAll("#courses input");
        const values = Array.from(inputs).map(input => input.value);
        saveStorageItem("courses", values);
    })

    const campus = createElement("select", {append: base});
    campus.disabled = true;
    const pending = createElement("option", {append: campus, tc: "Pending"});
    pending.disabled = true;
    pending.selected = true;
    
    const remButton = createElement("button", {append: base, tc: "\u{2A2F}"});
    remButton.addEventListener("click", e => {
        base.remove();

        const inputs = document.querySelectorAll("#courses input");
        const values = Array.from(inputs).map(input => input.value);
        saveStorageItem("courses", values);
    });

    document.querySelector("#courses").appendChild(base);
    console.log("[Scraper] Added course!");

    return base;
}

async function fetchCourse(courseName) {
    console.log("[Scraper] Fetching course...", courseName);
    // Get URL from course name
    const url = courseToURL(courseName);

    // Fetch URL
    const request = await fetch(url);
    const code = request.status;

    // Ensure course exists
    if (code !== 200) return;

    console.log("[Scraper] Course found!", courseName);

    // Parse HTML
    const html = await request.text();
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");

    console.log("[Scraper] Course parsed to HTML!", courseName, doc);

    // Get all courses under the specified semester
    const semester = document.querySelector("#semester").value;
    if (!semester || !String(semester).match(/^(1|2)$/)) return;

    const semesterElement = doc.querySelectorAll(`#availability > .cmp-course-accordion > .cmp-course-accordion--container > .cmp-course-accordion--container-content`)[Number(semester) - 1];
    if (!semesterElement) {
        console.log("[Scraper] Could not find semester element!", semester);

        let courseDiv = document.querySelector(`input[name=${courseName}]`).parentNode;
        let campusSelect = courseDiv.querySelector("select");

        campusSelect.innerHTML = "";

        createElement("option", {append: campusSelect, tc: "This course may not have subject availability visible."});
        const originalTransition = campusSelect.style.transition || "";
        const originalOutline = campusSelect.style.outline || "";
        setTimeout(() => campusSelect.style.transition = "outline 0.5s", 1);
        setTimeout(() => campusSelect.style.outline = originalOutline || "2px solid transparent", 2);
        setTimeout(() => campusSelect.style.outline = "2px solid red", 3);

        setTimeout(() => campusSelect.style.outline = originalOutline || "2px solid transparent", 2000);
        setTimeout(() => campusSelect.style.transition = originalTransition, 3000);
        return;
    }

    // const campusElements = Array.from(semesterElement.querySelectorAll(".cmp-course-accordion__class-details-campustitle"));
    const campusElements = Array.from(semesterElement.querySelectorAll(":scope > .cmp-course-accordion__class-details > .cmp-course-accordion"))
    const campuses = Array.from(semesterElement.querySelectorAll("h4.cmp-course-accordion__class-details-campustitle"))
        .map(el => el.textContent);
    
    console.log(campusElements, campuses)

    console.log("[Scraper] Beginning parsing course data...", courseName);

    let courseData = {};
    // Campus -> Class Title -> Available Courses
    for (const [x, campus] of campuses.entries()) {
        console.log("[Scraper] Parsing course data from campus...", campus);

        const classTitleElements = Array.from(campusElements[x].querySelectorAll("span.cmp-course-accordion__title"));
        const classTitles = classTitleElements.map(el => String(el.textContent).split(":").at(-1).trim());

        console.log(classTitleElements);

        // Save branch of course data
        courseData[campus] = {};

        const classContainers = Array.from(campusElements[x].querySelectorAll(":scope > .cmp-course-accordion--group > .cmp-course-accordion--container > .cmp-course-accordion--container-content"));
        console.log(classContainers);
        // Class Titles : Class Containers = 1:1
        for (let i = 0; i < classTitles.length; i++) {
            const classTitle = classTitles[i];
            const classContainer = classContainers[i];

            courseData[campus][classTitle] = {};

            console.log("[Scraper] Parsing course data from class title...", classTitle);

            const sessionElements = Array.from(classContainer.querySelectorAll(".cmp-course-accordion--container-session"));
            for (const session of sessionElements) {
                const generalInfoContainer = session.querySelector(".cmp-course-accordion--container-cards");
                const timeInfoContainer = session.querySelector(".cmp-course-accordion--container-table.cmp-info-table");

                // const classNumber = generalInfoContainer.children[0].querySelector("h6").textContent.split("Class number").at(-1).trim();
                const classNumber = generalInfoContainer.querySelector(":scope > div.cmp-course-accordion--card:nth-child(1) > h6").textContent.split("Class number").at(-1).trim();
                const size = generalInfoContainer.querySelector(":scope > div.cmp-course-accordion--card:nth-child(3) > h6").textContent.split("Size").at(-1).trim();
                const available = generalInfoContainer.querySelector(":scope > div.cmp-course-accordion--card:nth-child(4) > h6").textContent.split("Available").at(-1).trim();
                // if (String(available) === "0") continue;
                
                const percentage = Math.round((Number(available) / Number(size)) * 100);
                const tbody = timeInfoContainer.querySelector("tbody");

                const dates = [
                    ...Array.from(tbody.querySelectorAll("td:nth-child(1)")).map(r => r.textContent?.trim() || "N/A"),
                    ...Array.from(tbody.querySelectorAll("td:nth-child(1) > .table-content")).map(r => r.textContent?.trim() || "N/A")
                ]

                const days = [
                    ...Array.from(tbody.querySelectorAll("td:nth-child(2)")).map(r => r.textContent?.trim() || "N/A"),
                    ...Array.from(tbody.querySelectorAll("td:nth-child(2) > .table-content")).map(r => r.textContent?.trim() || "N/A")
                ];

                const times = [
                    ...Array.from(tbody.querySelectorAll("td:nth-child(3)")).map(r => r.textContent?.trim() || "N/A"),
                    ...Array.from(tbody.querySelectorAll("td:nth-child(3) > .table-content")).map(r => r.textContent?.trim() || "N/A")
                ]

                const courseCampuses = [
                    ...Array.from(tbody.querySelectorAll("td:nth-child(4)")).map(r => r.textContent?.trim() || "Not yet assigned"),
                    ...Array.from(tbody.querySelectorAll("td:nth-child(4) > .table-content")).map(r => r.textContent?.trim() || "Not yet assigned")
                ]

                const locations = [
                    ...Array.from(tbody.querySelectorAll("td:nth-child(5)")).map(r => r.textContent?.trim() || "Not yet assigned"),
                    ...Array.from(tbody.querySelectorAll("td:nth-child(5) > .table-content")).map(r => r.textContent?.trim() || "Not yet assigned")
                ]

                const instructors = [
                    ...Array.from(tbody.querySelectorAll("td:nth-child(6)")).map(r => r.textContent?.trim() || "Not yet assigned"),
                    ...Array.from(tbody.querySelectorAll("td:nth-child(6) > .table-content")).map(r => r.textContent?.trim() || "Not yet assigned")
                ]

                // Convert all arrays into a single array of objects
                const rows = dates.map((date, idx) => {return {
                    date: date,
                    day: days[idx],
                    time: times[idx],
                    location: locations[idx],
                    instructor: instructors[idx],
                    campus: courseCampuses[idx]
                }});

                // Save data into tree
                courseData[campus][classTitle][classNumber] = {
                    totalSize: size,
                    available: available,
                    percentage: percentage,
                    rows: rows
                }
            }
        }
    }
    
    console.log("[Scraper] Course data parsed!", courseName);

    // Save data into tree
    allCourseData[courseName] = courseData;
    // saveCourseData();
    console.log("[Scraper] Course data saved!", courseName);

    let courseDiv = document.querySelector(`input[name=${courseName}]`).parentNode;
    let campusSelect = courseDiv.querySelector("select");

    campusSelect.innerHTML = "";
    campusSelect.disabled = false;

    for (const campus in courseData) {
        // Ensure that classes are available
        if (!courseData[campus]) continue;

        let option = document.createElement("option");
        option.value = campus;
        option.textContent = campus;
        campusSelect.appendChild(option);
    }

    console.log("[Scraper] Campus options added!", courseName);
}

function findTimetables() {
    chrome.runtime.sendMessage({ type: "CLOSE_ALL" }, res => {
        if (chrome.runtime.lastError) {
            console.log("(!) Couldn't connect to any extension scripts.", chrome.runtime.lastError);
            return;
        }
    });

    chrome.tabs.create({ 
        url: chrome.runtime.getURL("timetables.html") 
    });
}


document.addEventListener("DOMContentLoaded", async () => {

    loadInputs();

    document.querySelector("#add").onclick = () => addCourse();
    document.querySelector("#find").onclick = () => findTimetables();

});

chrome.runtime.onMessage.addListener((msg, sender) => {
    if (msg.type === "READY") {
        chrome.runtime.sendMessage({
            type: "COURSE_DATA",
            courseData: {
                selections: {
                    codes: Array.from(document.querySelectorAll("#courses input")).map(input => input.value),
                    campuses: Array.from(document.querySelectorAll("#courses select")).map(select => select.value)
                },
                data: allCourseData
            }
        })
    }
});