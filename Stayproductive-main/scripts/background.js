chrome.runtime.onInstalled.addListener(() => {
  console.log("Extension installed");

  // Set today's date on install
  chrome.storage.local.set({ lastResetDate: new Date().toDateString() });

  chrome.declarativeNetRequest.getDynamicRules((rules) => {
    console.log("Currently active dynamic rules:", rules);
  });
});

// Handle block messages
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "blockHost" && message.host) {
    const hostname = message.host;
    const ruleId = Date.now();

    const rule = {
      id: ruleId,
      priority: 1,
      action: { type: "block" },
      condition: {
        urlFilter: hostname,
        resourceTypes: ["main_frame"]
      }
    };

    chrome.declarativeNetRequest.updateDynamicRules({
      addRules: [rule],
      removeRuleIds: []
    }, () => {
      console.log(`Blocking rule added for: ${hostname}`);
      sendResponse({ success: true });
    });

    return true; // async response
  }
});

let currentHostname = null;
let startTime = null;

function getHostnameFromUrl(url) {
  try {
    if (
      !url ||
      url.startsWith("chrome://") ||
      url.startsWith("chrome-extension://") ||
      url.startsWith("about:") ||
      url === "newtab"
    ) {
      return null;
    }
    return new URL(url).hostname;
  } catch {
    return null;
  }
}


function saveTimeSpent() {
  if (!currentHostname || !startTime) return;

  const timeSpent = Math.floor((Date.now() - startTime) / 1000);
  const today = new Date().toDateString();

  chrome.storage.local.get({ usage: {}, lastResetDate: "", dailyLimits: {} }, (data) => {
    const usage = data.usage;
    const limits = data.dailyLimits;

    if (data.lastResetDate !== today) {
      chrome.storage.local.set({
        usage: {},
        lastResetDate: today,
        dailyLimits: Object.fromEntries(
          Object.entries(limits).map(([site, entry]) => [
            site,
            { ...entry, used: 0, lastUpdated: today }
          ])
        )
      });
      currentHostname = null;
      startTime = null;
      return;
    }

    usage[currentHostname] = (usage[currentHostname] || 0) + timeSpent;
    chrome.storage.local.set({ usage });

    if (limits[currentHostname]) {
      const entry = limits[currentHostname];
      entry.used = (entry.used || 0) + timeSpent;
      entry.lastUpdated = today;

      chrome.storage.local.set({ dailyLimits: limits });

      if (entry.limit > 0 && entry.used >= entry.limit) {
  const rule = {
    id: Math.floor(Math.random() * 100000), // unique ID
    priority: 1,
    action: { type: "block" },
    condition: {
      urlFilter: `||${currentHostname}^`,
      resourceTypes: ["main_frame"]
    }
  };

  chrome.declarativeNetRequest.updateDynamicRules({
    addRules: [rule]
  }, () => {
    console.log(`🚫 ${currentHostname} auto-blocked`);

    // Inject alert if possible
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]) {
        chrome.scripting.executeScript({
          target: { tabId: tabs[0].id },
          func: (site) => alert(`${site} has been blocked after reaching its daily limit.`),
          args: [currentHostname]
        });
      }
    });
  });
}


    }

    currentHostname = null;
    startTime = null;
  });
}



function updateActiveTab(tabId) {
  chrome.tabs.get(tabId, (tab) => {
    if (chrome.runtime.lastError || !tab.url) return;

    const hostname = getHostnameFromUrl(tab.url);
    if (hostname && hostname !== currentHostname) {
      saveTimeSpent();
      currentHostname = hostname;
      startTime = Date.now();
    }
  });
}

// Track tab switch
chrome.tabs.onActivated.addListener(activeInfo => {
  updateActiveTab(activeInfo.tabId);
});

// Track tab reloads
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (tab.active && changeInfo.status === 'complete') {
    updateActiveTab(tabId);
  }
});

// Track browser focus
chrome.windows.onFocusChanged.addListener(windowId => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    saveTimeSpent(); // user left browser
  } else {
    chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
      if (tabs[0]) updateActiveTab(tabs[0].id);
    });
  }
});

// Track user idle
chrome.idle.onStateChanged.addListener((newState) => {
  if (newState === "idle" || newState === "locked") {
    saveTimeSpent();
  }
});

// ✅ Reset checker: runs on startup
function checkAndResetIfNewDay() {
  const today = new Date().toDateString();

  chrome.storage.local.get({ lastResetDate: "" }, (data) => {
    if (data.lastResetDate !== today) {
      chrome.storage.local.set({ usage: {}, lastResetDate: today }, () => {
        console.log("✅ Usage data reset due to new day check:", today);
      });
    }
  });
}

// Set up alarm to run at midnight
function scheduleMidnightAlarm() {
  const now = new Date();
  const nextMidnight = new Date();
  nextMidnight.setHours(24, 0, 1, 0); // 00:01 AM

  const delayInMinutes = (nextMidnight.getTime() - now.getTime()) / 60000;

  chrome.alarms.create("midnightReset", {
    delayInMinutes,
    periodInMinutes: 1440 // 24 hours
  });

  console.log("🕛 Midnight alarm scheduled");
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "midnightReset") {
    chrome.storage.local.set({ usage: {}, lastResetDate: new Date().toDateString() }, () => {
      console.log("🕛 Usage reset via chrome.alarms");
    });
  }
});
checkAndResetIfNewDay();  // In case browser wasn't open at midnight
scheduleMidnightAlarm();  // Persistent reset trigger

