var WebsiteUrl;
var WebsiteHostName;

// Get current active tab’s URL and host
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    WebsiteUrl = tabs[0].url;
    WebsiteHostName = new URL(WebsiteUrl).hostname;
    document.getElementById("url").innerText = WebsiteHostName;

    loadDailyLimit(); // Load saved time limit for current site
});

// Function to show floating error/success message
function ShowError(text) {
    var div = document.createElement('div');
    div.setAttribute('id', 'ERRORcontainer');
    div.innerHTML = `
        <div class="ERROR">
            <p>${text}</p>     
        </div>`;
    document.getElementsByClassName("bottomItem")[0].appendChild(div);
    setTimeout(() => {
        const el = document.getElementById("ERRORcontainer");
        if (el) el.remove();
    }, 3000);
}

// On button click, add a blocking rule
document.getElementById("btn").addEventListener("click", () => {
    if (WebsiteUrl.toLowerCase().startsWith("chrome://")) {
        ShowError("You cannot block a Chrome URL");
        return;
    }

    chrome.declarativeNetRequest.getDynamicRules((existingRules) => {
        const alreadyBlocked = existingRules.some(rule =>
            rule.condition.urlFilter === WebsiteHostName
        );

        if (alreadyBlocked) {
            ShowError("This URL is already blocked");
            return;
        }

        const newRule = {
            id: Date.now() % 100000, // Generate unique-ish rule ID
            priority: 1,
            action: { type: "block" },
            condition: {
                urlFilter: WebsiteHostName,
                resourceTypes: ["main_frame"]
            }
        };

        chrome.declarativeNetRequest.updateDynamicRules({
            addRules: [newRule]
        }, () => {
            if (chrome.runtime.lastError) {
                ShowError("Failed to block the site.");
            } else {
                ShowError(`${WebsiteHostName} is now blocked`);
                updateBlockedList(); // update UI
            }
        });
    });
});

// Show currently blocked URLs
function updateBlockedList() {
    chrome.declarativeNetRequest.getDynamicRules((rules) => {
        const list = document.getElementById("blockedList");
        if (!list) return;

        list.innerHTML = "";

        if (rules.length === 0) {
            const li = document.createElement("li");
            li.textContent = "No sites currently blocked.";
            list.appendChild(li);
            return;
        }

        for (const rule of rules) {
            if (!rule.condition || !rule.condition.urlFilter) continue;

            const li = document.createElement("li");
            li.style.display = "flex";
            li.style.justifyContent = "space-between";
            li.style.alignItems = "center";

            li.innerHTML = `
                <span>${rule.condition.urlFilter}</span>
                <button class="unblock-btn" data-ruleid="${rule.id}">❌</button>
            `;

            list.appendChild(li);
        }

        document.querySelectorAll(".unblock-btn").forEach(button => {
            button.addEventListener("click", (e) => {
                const ruleId = parseInt(e.target.getAttribute("data-ruleid"));
                chrome.declarativeNetRequest.updateDynamicRules({
                    removeRuleIds: [ruleId]
                }, () => {
                    if (chrome.runtime.lastError) {
                        ShowError("Failed to unblock site.");
                    } else {
                        ShowError("Site unblocked.");
                        updateBlockedList(); // Refresh list
                    }
                });
            });
        });
    });
}

// Format seconds to mm:ss
function formatTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins} min ${secs} sec`;
}

// Load time spent data
function loadUsageStats() {
    chrome.storage.local.get({ usage: {} }, (data) => {
        const usageList = document.getElementById("usageList");
        usageList.innerHTML = '';

        const usageEntries = Object.entries(data.usage);
        if (usageEntries.length === 0) {
            usageList.innerHTML = '<li>No usage data yet</li>';
            return;
        }

        usageEntries.sort((a, b) => b[1] - a[1]);

        for (const [host, timeInSec] of usageEntries) {
            if (!host || host === "null" || host === "newtab") continue;

            const li = document.createElement("li");
            li.textContent = `${host} — ${formatTime(timeInSec)}`;
            usageList.appendChild(li);
        }
    });
}

// ⏳ Load daily limit for the current site
function loadDailyLimit() {
    chrome.storage.local.get({ dailyLimits: {} }, (data) => {
        const limits = data.dailyLimits;
        const entry = limits[WebsiteHostName];
        if (entry && entry.limit) {
            document.getElementById("limitInput").value = entry.limit.toString();
        }
    });
}

// 💾 Save new limit on change
document.getElementById("limitInput").addEventListener("change", () => {
    const selectedLimit = parseInt(document.getElementById("limitInput").value);

    chrome.storage.local.get({ dailyLimits: {} }, (data) => {
        const limits = data.dailyLimits;
        limits[WebsiteHostName] = {
            limit: selectedLimit,
            used: 0,
            lastUpdated: new Date().toDateString()
        };
        chrome.storage.local.set({ dailyLimits: limits }, () => {
            ShowError("Daily limit updated!");
        });
    });
});

function formatTimeLimit(secs) {
    const min = Math.floor(secs / 60);
    const sec = secs % 60;
    return `${min} min${min > 0 ? "" : ""}${sec > 0 ? ` ${sec} sec` : ""}`;
}

function loadDailyLimitStats() {
    chrome.storage.local.get({ usage: {}, dailyLimits: {} }, (data) => {
        const list = document.getElementById("limitList");
        list.innerHTML = '';

        const limits = data.dailyLimits;
        const usage = data.usage;

        const entries = Object.entries(limits)
        .filter(([_, entry]) => entry.limit !== 0)
        .sort((a, b) => (usage[b[0]] || 0) - (usage[a[0]] || 0));

        for (const [host, entry] of entries) {
        const used = usage[host] || 0;
        const limit = entry.limit;
        const color =
        used >= limit ? "red" :
        used >= 0.8 * limit ? "orange" :
        "green";

        const li = document.createElement("li");
        li.innerHTML = `
          <div style="display: flex; flex-direction: column;">
            <span title="${host} – ${formatTimeLimit(used)} / ${formatTimeLimit(limit)}"
              style="color:${color}; font-weight:500; margin-bottom: 4px;">
              ${host} — ${formatTimeLimit(used)} of ${formatTimeLimit(limit)} used
            </span>

            <div style="height: 6px; background: #eee; border-radius: 3px; overflow: hidden;">
              <div style="width: ${Math.min(100, used / limit * 100)}%; height: 100%; background: ${color}; transition: width 0.3s ease;"></div>
            </div>
          </div>
        `;
        list.appendChild(li);
    }
    });
}

document.addEventListener("DOMContentLoaded", () => {
    updateBlockedList();
    loadUsageStats();
    loadDailyLimitStats(); 
});

