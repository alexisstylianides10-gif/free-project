/* Hours are in Nicosia time, whatever the visitor's clock says. */
(function () {
  var WEEK = {
    1: ["08:00", "19:00"], 2: ["08:00", "19:00"], 3: ["08:00", "19:00"],
    4: null, 5: ["08:00", "19:00"], 6: ["07:30", "17:00"], 0: null
  };
  var SPECIAL = { // Christmas 2026
    "2026-12-24": ["08:00", "18:00"],
    "2026-12-25": null, "2026-12-26": null, "2026-12-27": null
  };
  var DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  function nicosiaNow() {
    var parts = {};
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Nicosia", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short"
    }).formatToParts(new Date()).forEach(function (p) { parts[p.type] = p.value; });
    var wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
    return { date: parts.year + "-" + parts.month + "-" + parts.day, dow: wd, hm: parts.hour + ":" + parts.minute };
  }
  function fmt(t) { return t.replace(/^0/, ""); }

  var now = nicosiaNow();

  // Christmas note: shown until the end of 27 Dec 2026, then removed.
  if (now.date > "2026-12-27") {
    document.querySelectorAll("[data-xmas]").forEach(function (el) { el.remove(); });
  }

  // Highlight today in any hours table.
  document.querySelectorAll("table.hours tr[data-dow='" + now.dow + "']").forEach(function (tr) {
    tr.classList.add("is-today");
  });

  // Today's hours box.
  var box = document.getElementById("today");
  if (!box) return;
  var special = Object.prototype.hasOwnProperty.call(SPECIAL, now.date);
  var hours = special ? SPECIAL[now.date] : WEEK[now.dow];
  var when = box.querySelector(".when"), status = box.querySelector(".status"), day = box.querySelector(".day");
  day.textContent = "Today, " + DAYS[now.dow] + (special ? " (Christmas hours)" : "");
  if (!hours) {
    when.textContent = "Closed today";
    status.textContent = "Closed"; status.className = "status closed";
  } else {
    when.textContent = fmt(hours[0]) + " – " + fmt(hours[1]);
    var open = now.hm >= hours[0] && now.hm < hours[1];
    status.textContent = open ? "Open now" : (now.hm < hours[0] ? "Opens at " + fmt(hours[0]) : "Closed for today");
    status.className = "status " + (open ? "open" : "closed");
  }
  box.hidden = false;
})();
