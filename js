// ==UserScript==
// @name         Microsoft Bing Rewards 自动搜索助手
// @name:en      Microsoft Bing Rewards Auto Searcher
// @namespace    WretchedSniper
// @version      1.3.2
// @description  自动完成 Microsoft Rewards 在必应（Bing）上的每日搜索任务，带有可配置的UI界面，模拟人工操作以提高安全性。目前最稳定的脚本，全自动完成电脑端90分任务。
// @description:en  Automatically completes Microsoft Rewards daily search tasks on Bing. Features a configurable UI and mimics human behavior for better safety.
// @author       WretchedSniper
// @match        *://*.bing.com/*
// @grant        none
// @run-at       document-end
// @license      MIT
// @icon         https://www.bing.com/favicon.ico
// @downloadURL https://update.greasyfork.org/scripts/538825/Microsoft%20Bing%20Rewards%20%E8%87%AA%E5%8A%A8%E6%90%9C%E7%B4%A2%E5%8A%A9%E6%89%8B.user.js
// @updateURL https://update.greasyfork.org/scripts/538825/Microsoft%20Bing%20Rewards%20%E8%87%AA%E5%8A%A8%E6%90%9C%E7%B4%A2%E5%8A%A9%E6%89%8B.meta.js
// ==/UserScript==

(function () {
    'use strict';

    if (window !== window.top) return;

    let mainPageSearchTerms = [];
    let iframeSearchTerms = [];
    let usedSearchTerms = [];
    let dailyTasksData = [];
    let currentProgress = {
        current: 0,
        total: 0,
        lastChecked: 0,
        completed: false,
        noProgressCount: 0
    };
    let isSearching = false;
    let countdownTimer = null;

    const fallbackSearchTerms = [
        'iPhone', 'Tesla', 'NVIDIA', 'Microsoft', 'weather', 'news today',
        'best movies', 'recipe', 'travel', 'technology', 'sports scores',
        'stock market', 'music playlist', 'fitness tips', 'book reviews'
    ];

    const config = {
        restTime: 5 * 60,
        scrollTime: 10,
        waitTime: 10,
        searchInterval: [5, 10],
        maxNoProgressCount: 3,
        fallbackSearchCount: 60
    };

    const searchState = {
        currentAction: 'idle',
        countdown: 0,
        needRest: false,
        isCollapsed: true,
        fallbackMode: false
    };

    const STORAGE_KEY = 'bing_rewards_auto_searcher_state';
    const CONFIG_STORAGE_KEY = 'bing_rewards_config';

    function isDarkMode() {
        const html = document.documentElement;
        if (html.classList.contains('b_dark') || document.body.classList.contains('b_dark')) return true;
        if (html.getAttribute('data-darkmode') === 'true') return true;
        if (document.body) return false;
        return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }

    function getTheme() {
        const dark = isDarkMode();
        return {
            bg: dark ? '#2d2d2d' : '#fff',
            border: dark ? '#444' : '#ddd',
            text: dark ? '#e0e0e0' : '#333',
            textSecondary: dark ? '#aaa' : '#666',
            inputBg: dark ? '#3a3a3a' : '#fff',
            inputBorder: dark ? '#555' : '#ccc',
            accent: '#0078d4',
            accentDanger: '#d83b01',
        };
    }

    function saveConfig() {
        try {
            localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify({
                restTime: config.restTime,
                scrollTime: config.scrollTime,
                waitTime: config.waitTime,
                maxNoProgressCount: config.maxNoProgressCount,
                fallbackSearchCount: config.fallbackSearchCount
            }));
        } catch (e) { /* ignore */ }
    }

    function loadConfig() {
        try {
            const saved = localStorage.getItem(CONFIG_STORAGE_KEY);
            if (saved) {
                const c = JSON.parse(saved);
                if (c.restTime) config.restTime = c.restTime;
                if (c.scrollTime) config.scrollTime = c.scrollTime;
                if (c.waitTime) config.waitTime = c.waitTime;
                if (c.maxNoProgressCount) config.maxNoProgressCount = c.maxNoProgressCount;
                if (typeof c.fallbackSearchCount === 'number' && c.fallbackSearchCount > 0) {
                    config.fallbackSearchCount = c.fallbackSearchCount;
                }
            }
        } catch (e) { /* ignore */ }
    }

    loadConfig();

    function saveState() {
        const state = {
            isSearching: isSearching,
            currentProgress: currentProgress,
            fallbackMode: searchState.fallbackMode,
            usedSearchTerms: usedSearchTerms,
            searchStartTime: Date.now(),
            lastActivityTime: Date.now(),
            mainPageSearchTerms: mainPageSearchTerms,
            iframeSearchTerms: iframeSearchTerms
        };
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
            console.log('状态已保存到本地存储');
        } catch (e) {
            console.log('保存状态失败:', e.message);
        }
    }

    function loadState() {
        try {
            const savedState = localStorage.getItem(STORAGE_KEY);
            if (savedState) {
                const state = JSON.parse(savedState);
                const timeSinceLastActivity = Date.now() - (state.lastActivityTime || 0);
                const maxInactiveTime = 5 * 60 * 1000;
                if (timeSinceLastActivity > maxInactiveTime) {
                    console.log('状态已过期，清除本地存储');
                    clearState();
                    return null;
                }
                console.log('从本地存储加载状态:', state);
                return state;
            }
        } catch (e) {
            console.log('加载状态失败:', e.message);
        }
        return null;
    }

    function clearState() {
        try {
            localStorage.removeItem(STORAGE_KEY);
            console.log('已清除本地存储状态');
        } catch (e) {
            console.log('清除状态失败:', e.message);
        }
    }

    function createUI() {
        const theme = getTheme();
        const container = document.createElement('div');
        container.id = 'rewards-helper-container';
        container.style.cssText = `
            position: fixed;
            bottom: 20px;
            right: 20px;
            background-color: ${theme.bg};
            color: ${theme.text};
            border: 1px solid ${theme.border};
            border-radius: 6px;
            padding: 8px;
            z-index: 10000;
            box-shadow: 0 2px 8px rgba(0,0,0,0.3);
            width: 260px;
            font-size: 12px;
            line-height: 1.4;
        `;
        const header = document.createElement('div');
        header.style.cssText = `
            font-weight: bold;
            margin-bottom: 6px;
            border-bottom: 1px solid ${theme.border};
            padding-bottom: 4px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            cursor: move;
            font-size: 13px;
        `;
        const headerTitle = document.createElement('span');
        headerTitle.textContent = 'Microsoft Rewards 助手';
        header.appendChild(headerTitle);
        const controlsContainer = document.createElement('div');
        controlsContainer.style.display = 'flex';
        controlsContainer.style.alignItems = 'center';
        const qrCodeImageUrls = [
            'https://image.baidu.com/search/down?url=https://wx2.sinaimg.cn/mw690/006nCHZDgy1i2fa24fhc5j30u017jage.jpg',
            'https://image.baidu.com/search/down?url=https://wx1.sinaimg.cn/mw690/006nCHZDgy1i2fay7ltqdj30u017jn67.jpg',
            'https://image.baidu.com/search/down?url=https://wx1.sinaimg.cn/mw690/006nCHZDgy1i3g6ouikq1j30u018pthj.jpg'
        ];
        const qrCodeContainer = document.createElement('div');
        qrCodeContainer.style.cssText = `
            display: none;
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            background-color: white;
            padding: 15px;
            border: 1px solid #ccc;
            border-radius: 5px;
            box-shadow: 0 0 10px rgba(0,0,0,0.2);
            z-index: 10002;
            flex-direction: row;
            gap: 15px;
        `;
        qrCodeImageUrls.forEach(url => {
            if (!url.startsWith('//')) {
                const img = document.createElement('img');
                img.src = url;
                img.style.cssText = `
                    width: 234px;
                    height: auto;
                    display: block;
                `;
                qrCodeContainer.appendChild(img);
            }
        });
        const minimizeBtn = document.createElement('span');
        minimizeBtn.id = 'minimize-btn';
        minimizeBtn.textContent = '折叠';
        minimizeBtn.style.cssText = `
            cursor: pointer;
            font-size: 14px;
            margin-right: 8px;
        `;
        minimizeBtn.onclick = toggleCollapse;
        controlsContainer.appendChild(minimizeBtn);
        const closeBtn = document.createElement('span');
        closeBtn.textContent = '×';
        closeBtn.style.cssText = `
            cursor: pointer;
            font-size: 18px;
        `;
        closeBtn.onclick = function () {
            container.style.display = 'none';
        };
        controlsContainer.appendChild(closeBtn);
        header.appendChild(controlsContainer);
        const content = document.createElement('div');
        content.id = 'rewards-helper-content';
        content.style.cssText = `
            margin-bottom: 6px;
        `;
        const progress = document.createElement('div');
        progress.id = 'rewards-progress';
        progress.textContent = '进度: 加载中...';
        content.appendChild(progress);
        const searchStatus = document.createElement('div');
        searchStatus.id = 'search-status';
        searchStatus.style.cssText = `
            margin-top: 3px;
            font-style: italic;
            color: ${theme.textSecondary};
            font-size: 11px;
        `;
        content.appendChild(searchStatus);
        const countdown = document.createElement('div');
        countdown.id = 'countdown';
        countdown.style.cssText = `
            margin-top: 3px;
            font-weight: bold;
            color: ${theme.accent};
        `;
        content.appendChild(countdown);
        const searchTermsContainer = document.createElement('div');
        searchTermsContainer.id = 'rewards-search-terms-container';
        searchTermsContainer.style.cssText = `
            margin-top: 6px;
            max-height: 120px;
            overflow-y: auto;
            font-size: 11px;
        `;
        const mainTermsTitle = document.createElement('div');
        mainTermsTitle.textContent = '主页面搜索词:';
        mainTermsTitle.style.fontWeight = 'bold';
        searchTermsContainer.appendChild(mainTermsTitle);
        const mainTerms = document.createElement('div');
        mainTerms.id = 'main-search-terms';
        mainTerms.style.cssText = `
            margin-bottom: 6px;
            padding-left: 8px;
        `;
        searchTermsContainer.appendChild(mainTerms);
        const iframeTermsTitle = document.createElement('div');
        iframeTermsTitle.textContent = '侧栏中推荐的搜索词:';
        iframeTermsTitle.style.fontWeight = 'bold';
        searchTermsContainer.appendChild(iframeTermsTitle);
        const iframeTerms = document.createElement('div');
        iframeTerms.id = 'iframe-search-terms';
        iframeTerms.style.cssText = `
            padding-left: 8px;
        `;
        searchTermsContainer.appendChild(iframeTerms);
        content.appendChild(searchTermsContainer);
        const dailyTasksSection = document.createElement('div');
        dailyTasksSection.id = 'daily-tasks-section';
        dailyTasksSection.style.cssText = `
            margin-top: 6px;
        `;
        const dailyTasksTitle = document.createElement('div');
        dailyTasksTitle.id = 'daily-tasks-summary';
        dailyTasksTitle.textContent = '每日任务：加载中...';
        dailyTasksTitle.style.cssText = `
            font-weight: bold;
            margin-bottom: 2px;
        `;
        dailyTasksSection.appendChild(dailyTasksTitle);
        const dailyTasksList = document.createElement('div');
        dailyTasksList.id = 'daily-tasks-list';
        dailyTasksList.style.cssText = `
            padding-left: 8px;
            margin-bottom: 6px;
            font-size: 11px;
        `;
        dailyTasksSection.appendChild(dailyTasksList);
        content.appendChild(dailyTasksSection);
        const configSection = document.createElement('div');
        configSection.id = 'rewards-config-section';
        configSection.style.cssText = `
            margin-top: 6px;
            border-top: 1px solid ${theme.border};
            padding-top: 6px;
        `;
        const configTitle = document.createElement('div');
        configTitle.textContent = '配置参数:';
        configTitle.style.fontWeight = 'bold';
        configSection.appendChild(configTitle);
        const configForm = document.createElement('div');
        configForm.style.cssText = `
            display: grid;
            grid-template-columns: auto auto;
            gap: 3px;
            margin-top: 3px;
            font-size: 11px;
        `;
        const configItems = [
            { label: '休息时间(分):', id: 'rest-time', value: config.restTime / 60, min: 1, max: 30 },
            { label: '滚动时间(秒):', id: 'scroll-time', value: config.scrollTime, min: 3, max: 30 },
            { label: '等待时间(秒):', id: 'wait-time', value: config.waitTime, min: 3, max: 30 },
            { label: '容错次数:', id: 'max-no-progress', value: config.maxNoProgressCount, min: 1, max: 10 },
            { label: '保底次数:', id: 'fallback-count', value: config.fallbackSearchCount, min: 1, max: 90 }
        ];
        configItems.forEach(item => {
            const label = document.createElement('label');
            label.setAttribute('for', item.id);
            label.textContent = item.label;
            configForm.appendChild(label);
            const input = document.createElement('input');
            input.type = 'number';
            input.id = item.id;
            input.value = item.value;
            input.min = item.min;
            input.max = item.max;
            input.style.cssText = `width: 50px; background: ${theme.inputBg}; color: ${theme.text}; border: 1px solid ${theme.inputBorder}; border-radius: 3px; padding: 1px 3px;`;
            configForm.appendChild(input);
        });
        configSection.appendChild(configForm);
        setTimeout(() => {
            const restTimeInput = document.getElementById('rest-time');
            const scrollTimeInput = document.getElementById('scroll-time');
            const waitTimeInput = document.getElementById('wait-time');
            const maxNoProgressInput = document.getElementById('max-no-progress');
            const fallbackCountInput = document.getElementById('fallback-count');
            const doneCountInput = document.getElementById('done-count');
            if (restTimeInput) {
                restTimeInput.addEventListener('change', () => {
                    const restTime = parseInt(restTimeInput.value) || 5;
                    config.restTime = restTime * 60;
                    saveConfig();
                    updateStatus('休息时间已更新: ' + restTime + '分钟');
                });
            }
            if (scrollTimeInput) {
                scrollTimeInput.addEventListener('change', () => {
                    const scrollTime = parseInt(scrollTimeInput.value) || 10;
                    config.scrollTime = scrollTime;
                    saveConfig();
                    updateStatus('滚动时间已更新: ' + scrollTime + '秒');
                });
            }
            if (waitTimeInput) {
                waitTimeInput.addEventListener('change', () => {
                    const waitTime = parseInt(waitTimeInput.value) || 10;
                    config.waitTime = waitTime;
                    saveConfig();
                    updateStatus('等待时间已更新: ' + waitTime + '秒');
                });
            }
            if (maxNoProgressInput) {
                maxNoProgressInput.addEventListener('change', () => {
                    const maxNoProgressCount = parseInt(maxNoProgressInput.value) || 3;
                    config.maxNoProgressCount = maxNoProgressCount;
                    saveConfig();
                    updateStatus('容错次数已更新: ' + maxNoProgressCount + '次');
                });
            }
            if (fallbackCountInput) {
                fallbackCountInput.addEventListener('change', () => {
                    const fallbackCount = parseInt(fallbackCountInput.value) || 20;
                    config.fallbackSearchCount = Math.max(1, fallbackCount);
                    saveConfig();
                    updateStatus('保底搜索次数已更新: ' + config.fallbackSearchCount + '次');
                    if (searchState.fallbackMode) {
                        currentProgress.total = config.fallbackSearchCount;
                        updateProgressDisplay();
                    }
                });
            }
            if (doneCountInput) {
                doneCountInput.addEventListener('change', () => {
                    const done = Math.max(0, parseInt(doneCountInput.value) || 0);
                    // 手动指定已完成次数：覆盖当前进度，让脚本从该值接着搜
                    currentProgress.current = done;
                    currentProgress.lastChecked = done;
                    if (currentProgress.total > 0 && done >= currentProgress.total) {
                        currentProgress.completed = true;
                    } else {
                        currentProgress.completed = false;
                    }
                    saveState();
                    updateProgressDisplay();
                    updateStatus('已完成次数已设为 ' + done + '，将从这里继续');
                });
            }
        }, 1000);
        content.appendChild(configSection);
        const buttonsContainer = document.createElement('div');
        buttonsContainer.id = 'rewards-buttons-container';
        buttonsContainer.style.cssText = `
            display: flex;
            flex-direction: column;
            align-items: center;
            margin-top: 6px;
        `;
        const startSearchBtn = document.createElement('button');
        startSearchBtn.id = 'start-search-btn';
        startSearchBtn.textContent = '开始自动搜索';
        startSearchBtn.style.cssText = `
            padding: 4px 8px;
            cursor: pointer;
            background-color: ${theme.accent};
            color: white;
            border: none;
            border-radius: 3px;
            width: 100%;
            font-size: 12px;
        `;
        startSearchBtn.onclick = function () {
            if (!isSearching) {
                startAutomatedSearch();
            } else {
                stopAutomatedSearch();
            }
        };
        buttonsContainer.appendChild(startSearchBtn);
        const linksContainer = document.createElement('div');
        linksContainer.style.cssText = `
            display: flex;
            justify-content: center;
            gap: 15px;
            margin-top: 8px;
            width: 100%;
        `;
        const supportAuthorContainer = document.createElement('div');
        supportAuthorContainer.style.cssText = 'position: relative;';
        const supportAuthorLink = document.createElement('span');
        supportAuthorLink.textContent = '🧧 支持作者';
        supportAuthorLink.style.cssText = 'cursor: pointer; font-size: 12px; color: #f44336; font-weight: bold;';
        supportAuthorLink.addEventListener('click', (e) => {
            e.preventDefault();
            qrCodeContainer.style.display = 'flex';
            const overlay = document.createElement('div');
            overlay.style.cssText = `
                position: fixed;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                background-color: rgba(0, 0, 0, 0.5);
                z-index: 10001;
            `;
            overlay.addEventListener('click', () => {
                document.body.removeChild(overlay);
                qrCodeContainer.style.display = 'none';
            });
            document.body.appendChild(overlay);
            if (qrCodeContainer.parentElement !== document.body) {
                document.body.appendChild(qrCodeContainer);
            }
        });
        supportAuthorContainer.appendChild(supportAuthorLink);
        supportAuthorContainer.appendChild(qrCodeContainer);
        linksContainer.appendChild(supportAuthorContainer);
        const rateLink = document.createElement('a');
        rateLink.href = 'https://greasyfork.org/zh-CN/scripts/538825/feedback#post-discussion';
        rateLink.target = '_blank';
        rateLink.textContent = '👍 给个好评';
        rateLink.style.cssText = 'font-size: 12px; color: #4CAF50; font-weight: bold; text-decoration: none;';
        linksContainer.appendChild(rateLink);
        buttonsContainer.appendChild(linksContainer);
        container.appendChild(header);
        container.appendChild(content);
        container.appendChild(buttonsContainer);
        document.body.appendChild(container);
        makeDraggable(container, header);
    }

    function makeDraggable(container, header) {
        let offsetX, offsetY;
        let isDragging = false;
        const onMouseDown = (e) => {
            if (window.getComputedStyle(e.target).cursor === 'pointer') return;
            isDragging = true;
            if (container.style.bottom || container.style.right) {
                const rect = container.getBoundingClientRect();
                container.style.left = rect.left + 'px';
                container.style.top = rect.top + 'px';
                container.style.right = '';
                container.style.bottom = '';
            }
            offsetX = e.clientX - container.offsetLeft;
            offsetY = e.clientY - container.offsetTop;
            document.body.style.userSelect = 'none';
            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp, { once: true });
        };
        const onMouseMove = (e) => {
            if (!isDragging) return;
            container.style.top = (e.clientY - offsetY) + 'px';
            container.style.left = (e.clientX - offsetX) + 'px';
        };
        const onMouseUp = () => {
            isDragging = false;
            document.body.style.userSelect = '';
            document.removeEventListener('mousemove', onMouseMove);
        };
        header.addEventListener('mousedown', onMouseDown);
    }

    function updateProgressDisplay(extra = '') {
        const progressElement = document.getElementById('rewards-progress');
        if (!progressElement) return;
        if (!currentProgress.total) {
            progressElement.textContent = extra ? extra : '进度: 加载中...';
            return;
        }
        const suffix = extra || (currentProgress.completed ? ' (已完成)' : (searchState.fallbackMode ? ' (按次数)' : ''));
        progressElement.textContent = `进度: ${currentProgress.current}/${currentProgress.total}${suffix}`;
    }

    function enableFallbackSearchMode(reason) {
        if (!searchState.fallbackMode) {
            searchState.fallbackMode = true;
            // 仅在尚无有效进度时才归零；若已从侧栏读到真实进度(如已手动搜过27次)，保留之
            if (currentProgress.current <= 0) {
                currentProgress.current = 0;
                currentProgress.lastChecked = 0;
            }
            currentProgress.noProgressCount = 0;
            currentProgress.completed = false;
        }
        // 仅当尚未从侧栏读到真实总数时，才用保底次数覆盖 total
        if (!currentProgress.realTotal) {
            currentProgress.total = config.fallbackSearchCount;
        }
        updateProgressDisplay();
        updateStatus(reason || `无法从侧栏获取积分，将按 ${config.fallbackSearchCount} 次搜索`);
        updateAndSaveState();
    }

    function updateStatus(message) {
        const statusElement = document.getElementById('search-status');
        if (statusElement) {
            statusElement.textContent = message;
            if (searchState.isCollapsed) {
                statusElement.style.display = 'block';
            }
        }
        console.log(message);
    }

    function toggleCollapse() {
        searchState.isCollapsed = !searchState.isCollapsed;
        applyCollapseState();
    }

    function applyCollapseState() {
        const searchTermsContainer = document.getElementById('rewards-search-terms-container');
        const configSection = document.getElementById('rewards-config-section');
        const dailyTasksSection = document.getElementById('daily-tasks-section');
        const tasksList = document.getElementById('daily-tasks-list');
        const content = document.getElementById('rewards-helper-content');
        const minimizeBtn = document.getElementById('minimize-btn');
        const statusElem = document.getElementById('search-status');
        if (searchState.isCollapsed) {
            if (searchTermsContainer) searchTermsContainer.style.display = 'none';
            if (configSection) configSection.style.display = 'none';
            if (tasksList) tasksList.style.display = 'none';
            if (content) {
                const progressElem = document.getElementById('rewards-progress');
                const countdownElem = document.getElementById('countdown');
                if (progressElem) progressElem.style.marginBottom = '0';
                if (statusElem) {
                    statusElem.style.marginTop = '3px';
                    statusElem.style.marginBottom = '0';
                }
                if (countdownElem && countdownElem.style.display !== 'none') {
                    countdownElem.style.marginBottom = '0';
                    countdownElem.style.marginTop = '3px';
                }
            }
            if (minimizeBtn) minimizeBtn.textContent = '展开';
        } else {
            if (searchTermsContainer) searchTermsContainer.style.display = 'block';
            if (configSection) configSection.style.display = 'block';
            if (tasksList) tasksList.style.display = 'block';
            if (content) {
                const progressElem = document.getElementById('rewards-progress');
                const countdownElem = document.getElementById('countdown');
                if (progressElem) progressElem.style.marginBottom = '';
                if (statusElem) {
                    statusElem.style.marginTop = '5px';
                    statusElem.style.marginBottom = '';
                }
                if (countdownElem) {
                    countdownElem.style.marginBottom = '';
                    countdownElem.style.marginTop = '5px';
                }
            }
            if (minimizeBtn) minimizeBtn.textContent = '折叠';
        }
    }

    function updateCountdown(seconds, action) {
        const countdownElement = document.getElementById('countdown');
        if (countdownElement) {
            if (seconds > 0) {
                let actionText = '';
                switch (action) {
                    case 'scrolling': actionText = '滚动中'; break;
                    case 'waiting': actionText = '等待中'; break;
                    case 'resting': actionText = '休息中'; break;
                    case 'checking': actionText = '检查中'; break;
                    default: actionText = '倒计时';
                }
                countdownElement.textContent = `${actionText}: ${seconds}秒`;
                countdownElement.style.display = 'block';
            } else {
                countdownElement.style.display = 'none';
            }
        }
    }

    function updateDailyTasksUI(tasks) {
        const tasksList = document.getElementById('daily-tasks-list');
        if (!tasksList) return;
        const summaryElem = document.getElementById('daily-tasks-summary');
        while (tasksList.firstChild) tasksList.removeChild(tasksList.firstChild);
        let summaryIcons = '';
        if (!tasks || tasks.length === 0) {
            summaryIcons = '✅✅✅';
        } else {
            summaryIcons = tasks.map(t => (t.status === '已完成' ? '✅' : t.status === '未完成' ? '❌' : '❔')).join('');
        }
        if (summaryElem) {
            summaryElem.textContent = `每日任务：${summaryIcons}`;
        }
        if (!tasks || tasks.length === 0) {
            const doneElem = document.createElement('div');
            doneElem.textContent = '每日任务已全部完成';
            doneElem.style.color = '#4CAF50';
            tasksList.appendChild(doneElem);
            return;
        }
        tasks.forEach(task => {
            const taskElem = document.createElement('div');
            taskElem.textContent = `${task.name}: ${task.status}`;
            taskElem.style.color = task.status === '未完成' ? '#d83b01' : '#4CAF50';
            tasksList.appendChild(taskElem);
        });
    }

    function openRewardsSidebar() {
        const pointsContainer = document.querySelector('.points-container');
        if (pointsContainer) {
            pointsContainer.click();
            console.log('已点击积分按钮，正在打开侧边栏...');
            return true;
        } else {
            console.log('未找到积分按钮');
            return false;
        }
    }

    function getDataFromIframe() {
        const iframe = document.querySelector('iframe');
        if (!iframe) {
            console.log('未找到iframe');
            return false;
        }
        try {
            const iframeDoc = iframe.contentDocument || iframe.contentWindow.document;
            console.log('成功访问iframe文档');
            (() => {
                const tasks = [];
                const offersContainer = iframeDoc.querySelector('#bingRewards .flyout_control_threeOffers');
                if (!offersContainer) {
                    console.log('[RewardsHelper] 未找到每日三连任务容器 .flyout_control_threeOffers，视为全部完成');
                    updateDailyTasksUI([]);
                    dailyTasksData = [];
                } else {
                    const offerDivs = offersContainer.querySelectorAll('div[aria-label*="Offer"]');
                    console.log('[RewardsHelper] 在每日任务容器中找到 offer 元素数量:', offerDivs.length);
                    offerDivs.forEach((div, idx) => {
                        if (tasks.length >= 3) return;
                        const ariaLabel = div.getAttribute('aria-label') || '';
                        console.log(`[RewardsHelper] DailyOffer(${idx}) aria-label:`, ariaLabel);
                        let status = '未知';
                        const lowerLabel = ariaLabel.toLowerCase();
                        if (lowerLabel.includes('offer not completed')) {
                            status = '未完成';
                        } else if (lowerLabel.includes('offer is completed') || lowerLabel.includes('offer completed')) {
                            status = '已完成';
                        }
                        const name = ariaLabel.split(' - ')[0] || `任务${idx + 1}`;
                        tasks.push({ name, status });
                    });
                    console.log('[RewardsHelper] 解析的每日任务:', tasks);
                    updateDailyTasksUI(tasks);
                    dailyTasksData = tasks;
                }
            })();
            let progressFound = false;
            const progressElement = iframeDoc.querySelector('.daily_search_row span:last-child');
            if (progressElement) {
                const progress = progressElement.textContent;
                console.log('搜索进度: ' + progress);
                const match = progress.match(/(\d+)\/(\d+)/);
                if (match) {
                    const current = parseInt(match[1]);
                    currentProgress.total = parseInt(match[2]);
                    searchState.fallbackMode = false;
                    if (currentProgress.lastChecked > 0 && current <= currentProgress.lastChecked && isSearching) {
                        console.log(`进度未增加: ${current} <= ${currentProgress.lastChecked}，已连续 ${currentProgress.noProgressCount + 1} 次未增加`);
                        currentProgress.noProgressCount++;
                        if (currentProgress.noProgressCount >= config.maxNoProgressCount) {
                            searchState.needRest = true;
                            console.log(`达到最大容错次数 ${config.maxNoProgressCount}，需要休息`);
                        }
                    } else if (current > currentProgress.lastChecked) {
                        console.log(`进度增加: ${current} > ${currentProgress.lastChecked}，重置未增加计数`);
                        currentProgress.noProgressCount = 0;
                    }
                    currentProgress.current = current;
                    currentProgress.lastChecked = current;
                    if (current >= currentProgress.total) {
                        currentProgress.completed = true;
                        console.log(`进度数字表明任务已完成: ${current}/${currentProgress.total}`);
                    }
                    updateProgressDisplay();
                    updateAndSaveState();
                    progressFound = true;
                }
            } else {
                console.log('未找到进度元素，检查完成提示');
            }
            // 新版 React 侧栏解析：进度文本为 "27/60" 形式，进度条带 role="progressbar"
            // 该逻辑独立于旧版选择器，命中后直接接管进度与完成判定
            if (!progressFound) {
                let newParsed = false;
                try {
                    // 1) 直接找形如 "27/60" 的进度文本节点
                    const allNodes = iframeDoc.querySelectorAll('p, span, div');
                    for (const node of allNodes) {
                        const txt = (node.textContent || '').trim();
                        const m = txt.match(/^(\d{1,3})\s*\/\s*(\d{1,3})$/);
                        if (m) {
                            const cur = parseInt(m[1]);
                            const tot = parseInt(m[2]);
                            if (tot > 0 && cur <= tot) {
                                console.log(`[新版侧栏] 解析到搜索进度: ${cur}/${tot}`);
                                currentProgress.total = tot;
                                currentProgress.realTotal = true; // 标记 total 来自侧栏真实读数，fallback 不再覆盖
                                searchState.fallbackMode = false;
                                if (currentProgress.lastChecked > 0 && cur <= currentProgress.lastChecked && isSearching) {
                                    currentProgress.noProgressCount++;
                                    if (currentProgress.noProgressCount >= config.maxNoProgressCount) {
                                        searchState.needRest = true;
                                    }
                                } else if (cur > currentProgress.lastChecked) {
                                    currentProgress.noProgressCount = 0;
                                }
                                currentProgress.current = cur;
                                currentProgress.lastChecked = cur;
                                if (cur >= tot) currentProgress.completed = true;
                                updateProgressDisplay();
                                updateAndSaveState();
                                progressFound = true;
                                newParsed = true;
                                break;
                            }
                        }
                    }
                    // 2) 兜底：找 role=progressbar，取 aria-valuetext / aria-valuenow 中的百分比
                    if (!newParsed) {
                        const pbar = iframeDoc.querySelector('[role="progressbar"][aria-label*="使用必应搜索"]');
                        if (pbar) {
                            const pct = parseInt(pbar.getAttribute('aria-valuenow'));
                            const label = (pbar.getAttribute('aria-label') || '');
                            console.log(`[新版侧栏] 找到必应搜索进度条: ${pct}% (label=${label})`);
                            if (!isNaN(pct) && currentProgress.total > 0) {
                                const derived = Math.round(currentProgress.total * pct / 100);
                                if (derived > currentProgress.current) {
                                    currentProgress.current = derived;
                                    currentProgress.lastChecked = derived;
                                    if (derived >= currentProgress.total) currentProgress.completed = true;
                                    updateProgressDisplay();
                                    updateAndSaveState();
                                }
                            }
                        }
                    }
                } catch (eNew) {
                    console.log('新版侧栏解析异常:', eNew.message);
                }
            }
            if (!progressFound) {
                const allElements = iframeDoc.querySelectorAll('*');
                let earnedTexts = [];
                for (let element of allElements) {
                    const text = element.textContent || '';
                    if (text.length < 500) {
                        if (text.includes('你已获得') && text.includes('积分')) {
                            earnedTexts.push(text);
                        }
                        if (text.includes('You earned') && text.includes('points')) {
                            earnedTexts.push(text);
                        }
                    }
                }
                const allEarnedText = earnedTexts.join(' ');
                console.log('收集到的相关文本:', earnedTexts);
                console.log('合并后的文本:', allEarnedText);
                if (allEarnedText.includes('你已获得') && allEarnedText.includes('积分') && allEarnedText.includes('每天继续搜索')) {
                    console.log('检测到中文假提示');
                    const currentMatch = allEarnedText.match(/你已获得\s*(\d+)\s*积分/);
                    const totalMatch = allEarnedText.match(/每天继续搜索并获得最多\s*(\d+)\s*奖励积分/);
                    if (currentMatch && totalMatch) {
                        const currentPoints = parseInt(currentMatch[1]);
                        const totalPoints = parseInt(totalMatch[1]);
                        console.log(`从中文假提示中提取: 当前${currentPoints}分，总共${totalPoints}分`);
                        currentProgress.current = currentPoints;
                        currentProgress.total = totalPoints;
                        currentProgress.lastChecked = currentPoints;
                        currentProgress.completed = false;
                        searchState.fallbackMode = false;
                        updateProgressDisplay(' (从提示获取)');
                        console.log(`从中文假提示更新进度: ${currentPoints}/${totalPoints}`);
                        updateAndSaveState();
                        return true;
                    }
                }
                if (allEarnedText.includes('You earned') && allEarnedText.includes('points') && allEarnedText.includes('Keep searching')) {
                    console.log('检测到英文假提示');
                    const currentMatch = allEarnedText.match(/You earned\s*(\d+)\s*points?(?:\s+already)?/i);
                    const totalMatch = allEarnedText.match(/(?:earn\s+up\s+to|get\s+up\s+to)\s*(\d+)\s*(?:Rewards\s+)?points?/i);
                    console.log('当前积分匹配:', currentMatch);
                    console.log('总积分匹配:', totalMatch);
                    if (currentMatch && totalMatch) {
                        const currentPoints = parseInt(currentMatch[1]);
                        const totalPoints = parseInt(totalMatch[1]);
                        console.log(`从英文假提示中提取: 当前${currentPoints}分，总共${totalPoints}分`);
                        currentProgress.current = currentPoints;
                        currentProgress.total = totalPoints;
                        currentProgress.lastChecked = currentPoints;
                        currentProgress.completed = false;
                        searchState.fallbackMode = false;
                        updateProgressDisplay(' (从提示获取)');
                        console.log(`从英文假提示更新进度: ${currentPoints}/${totalPoints}`);
                        updateAndSaveState();
                        return true;
                    } else {
                        console.log('英文假提示正则匹配失败');
                    }
                }
                if (allEarnedText.includes('你已获得') && allEarnedText.includes('积分') && !allEarnedText.includes('每天继续搜索')) {
                    console.log('找到中文完成文本');
                    const match = allEarnedText.match(/你已获得\s*(\d+)\s*积分/);
                    if (match) {
                        const totalPoints = parseInt(match[1]);
                        currentProgress.current = totalPoints;
                        currentProgress.total = totalPoints;
                        currentProgress.completed = true;
                        searchState.fallbackMode = false;
                        updateProgressDisplay(' (已完成)');
                        console.log(`搜索任务已完成! 总积分: ${totalPoints}`);
                        clearState();
                        return true;
                    }
                }
                if (allEarnedText.includes('You earned') && allEarnedText.includes('points already') && !allEarnedText.includes('Keep searching')) {
                    console.log('找到英文完成文本');
                    const match = allEarnedText.match(/You earned\s*(\d+)\s*points already/i);
                    if (match) {
                        const totalPoints = parseInt(match[1]);
                        currentProgress.current = totalPoints;
                        currentProgress.total = totalPoints;
                        currentProgress.completed = true;
                        searchState.fallbackMode = false;
                        updateProgressDisplay(' (已完成)');
                        console.log(`搜索任务已完成! 总积分: ${totalPoints}`);
                        clearState();
                        return true;
                    }
                }
            }
            let iframeTermsFound = false;
            try {
                const iframeWin = iframe.contentWindow;
                if (iframeWin && iframeWin.flyoutViewModel) {
                    const vm = iframeWin.flyoutViewModel;
                    const ss = (vm.flyoutResult && vm.flyoutResult.suggestedSearches) || vm.suggestedSearches;
                    if (ss && ss.suggestedItems) {
                        const terms = ss.suggestedItems.map(item => item.query).filter(q => q);
                        if (terms.length > 0) {
                            iframeSearchTerms = [...terms];
                            iframeTermsFound = true;
                            console.log('从flyoutViewModel变量找到iframe搜索词: ' + terms.length + '个');
                        }
                    }
                }
            } catch (e2) {
                console.log('从flyoutViewModel变量获取失败:', e2.message);
            }
            if (!iframeTermsFound) {
                try {
                    const scripts = iframeDoc.querySelectorAll('script');
                    for (const script of scripts) {
                        const text = script.textContent || '';
                        const idx = text.indexOf('window.flyoutViewModel');
                        if (idx === -1) continue;
                        const braceStart = text.indexOf('{', idx);
                        if (braceStart === -1) continue;
                        let depth = 0;
                        let braceEnd = -1;
                        for (let k = braceStart; k < text.length; k++) {
                            if (text[k] === '{') depth++;
                            else if (text[k] === '}') { depth--; if (depth === 0) { braceEnd = k; break; } }
                        }
                        if (braceEnd === -1) continue;
                        try {
                            const viewModel = JSON.parse(text.substring(braceStart, braceEnd + 1));
                            const ss = (viewModel.flyoutResult && viewModel.flyoutResult.suggestedSearches) || viewModel.suggestedSearches;
                            if (ss && ss.suggestedItems) {
                                const terms = ss.suggestedItems.map(item => item.query).filter(q => q);
                                if (terms.length > 0) {
                                    iframeSearchTerms = [...terms];
                                    iframeTermsFound = true;
                                    console.log('从script标签解析找到iframe搜索词: ' + terms.length + '个');
                                }
                            }
                        } catch (parseErr) {
                            console.log('JSON解析失败:', parseErr.message);
                        }
                        break;
                    }
                } catch (e3) {
                    console.log('从script标签解析搜索词失败:', e3.message);
                }
            }
            if (!iframeTermsFound) {
                const searchTermsContainer = iframeDoc.querySelector('.ss_items_wrapper');
                if (searchTermsContainer) {
                    const terms = [];
                    const spans = searchTermsContainer.querySelectorAll('span');
                    spans.forEach(span => {
                        terms.push(span.textContent);
                    });
                    if (terms.length > 0) {
                        iframeSearchTerms = [...terms];
                        iframeTermsFound = true;
                        console.log('从DOM找到iframe搜索词: ' + terms.length + '个');
                    }
                }
            }
            if (iframeTermsFound) {
                const termsContainer = document.getElementById('iframe-search-terms');
                if (termsContainer) {
                    while (termsContainer.firstChild) termsContainer.removeChild(termsContainer.firstChild);
                    iframeSearchTerms.forEach(term => {
                        const termElem = document.createElement('div');
                        termElem.textContent = term;
                        termsContainer.appendChild(termElem);
                    });
                }
            } else {
                console.log('所有方法均未找到iframe搜索词');
            }
            return true;
        } catch (e) {
            console.log('读取iframe内容出错: ' + e.message);
            return false;
        }
    }

    function getSearchTermsFromMainDoc() {
        const terms = [];
        const currentQ = new URLSearchParams(window.location.search).get('q') || '';
        document.querySelectorAll('.b_vList.b_divsec a[href*="/search?q="]').forEach(a => {
            const text = a.textContent.trim();
            if (text.length > 2 && text.length < 60 && text !== currentQ) {
                terms.push(text);
            }
        });
        if (terms.length === 0) {
            document.querySelectorAll('.rslist a[href*="/search?q="]').forEach(a => {
                const text = a.textContent.trim();
                if (text.length > 2 && text.length < 60 && text !== currentQ) {
                    terms.push(text);
                }
            });
        }
        if (terms.length === 0) {
            const suggestionsContainer = document.querySelector('.richrsrailsugwrapper');
            if (suggestionsContainer) {
                suggestionsContainer.querySelectorAll('.richrsrailsuggestion_text').forEach(el => {
                    terms.push(el.textContent.trim());
                });
            }
        }
        if (terms.length > 0) {
            mainPageSearchTerms = [...new Set(terms)];
            const termsContainer = document.getElementById('main-search-terms');
            if (termsContainer) {
                termsContainer.textContent = '';
                mainPageSearchTerms.forEach(term => {
                    const termElem = document.createElement('div');
                    termElem.textContent = term;
                    termsContainer.appendChild(termElem);
                });
            }
            console.log('找到主页面搜索词: ' + mainPageSearchTerms.length + '个');
            return true;
        } else {
            console.log('未找到主页面搜索词');
            return false;
        }
    }

    function ensureFallbackSearchTerms() {
        if (mainPageSearchTerms.length === 0 && iframeSearchTerms.length === 0) {
            mainPageSearchTerms = [...fallbackSearchTerms];
            const termsContainer = document.getElementById('main-search-terms');
            if (termsContainer) {
                termsContainer.textContent = '';
                mainPageSearchTerms.forEach(term => {
                    const termElem = document.createElement('div');
                    termElem.textContent = term;
                    termsContainer.appendChild(termElem);
                });
            }
            console.log('[RewardsHelper] 使用保底搜索词:', fallbackSearchTerms);
            updateStatus('使用保底搜索词启动');
            return true;
        }
        return false;
    }

    function getRewardsData(callback, retryCount = 0, maxRetries = 3) {
        updateStatus('正在获取奖励数据...');
        if (openRewardsSidebar()) {
            let attempts = 0;
            const maxAttempts = 20;
            const checkIframeReady = () => {
                attempts++;
                try {
                    const iframe = document.querySelector('iframe');
                    if (!iframe) {
                        if (attempts < maxAttempts) {
                            setTimeout(checkIframeReady, 500);
                            return;
                        } else {
                            throw new Error('未找到iframe');
                        }
                    }
                    let iframeDoc;
                    try {
                        iframeDoc = iframe.contentDocument || iframe.contentWindow.document;
                    } catch (e) {
                        console.log('iframe 跨域无法读取:', e.message);
                        const mainTermsLoaded = getSearchTermsFromMainDoc();
                        if (!currentProgress.total && !currentProgress.completed) {
                            enableFallbackSearchMode('iframe跨域无法读取，将按 ' + config.fallbackSearchCount + ' 次搜索');
                        } else {
                            updateStatus('数据获取成功 (保底模式)');
                        }
                        updateAndSaveState();
                        if (currentProgress.completed) {
                            updateStatus('搜索任务已完成！');
                            if (isSearching) {
                                showCompletionNotification();
                                stopAutomatedSearch();
                            }
                        }
                        if (searchState.needRest && isSearching && !searchState.fallbackMode) {
                            startResting();
                        } else if (callback) {
                            callback();
                        }
                        return;
                    }
                    if (!iframeDoc || iframeDoc.readyState !== 'complete') {
                        if (attempts < maxAttempts) {
                            setTimeout(checkIframeReady, 500);
                            return;
                        } else {
                            throw new Error('iframe未完全加载');
                        }
                    }
                    const iframeLoaded = getDataFromIframe();
                    const mainTermsLoaded = getSearchTermsFromMainDoc();
                    if (!iframeLoaded && !mainTermsLoaded) {
                        throw new Error('获取数据失败');
                    }
                    if (!currentProgress.total && !currentProgress.completed) {
                        enableFallbackSearchMode('无法从侧栏获取积分，将按 ' + config.fallbackSearchCount + ' 次搜索');
                    } else {
                        updateStatus('数据获取成功');
                    }
                    updateAndSaveState();
                    if (currentProgress.completed) {
                        updateStatus('搜索任务已完成！');
                        if (isSearching) {
                            showCompletionNotification();
                            stopAutomatedSearch();
                        }
                    }
                    if (searchState.needRest && isSearching && !searchState.fallbackMode) {
                        startResting();
                    } else if (callback) {
                        callback();
                    }
                } catch (error) {
                    console.log(`数据获取尝试 ${attempts} 失败:`, error.message);
                    if (attempts >= maxAttempts) {
                        if (retryCount < maxRetries) {
                            console.log(`第 ${retryCount + 1} 次重试获取数据...`);
                            updateStatus(`获取数据失败，正在重试 (${retryCount + 1}/${maxRetries})...`);
                            setTimeout(() => {
                                getRewardsData(callback, retryCount + 1, maxRetries);
                            }, 2000);
                        } else {
                            enableFallbackSearchMode('无法从侧栏获取积分，将按 ' + config.fallbackSearchCount + ' 次搜索');
                            if (callback) callback();
                        }
                    } else {
                        setTimeout(checkIframeReady, 500);
                    }
                }
            };
            setTimeout(checkIframeReady, 500);
        } else {
            if (retryCount < maxRetries) {
                console.log(`未找到积分按钮，重试中... (${retryCount + 1}/${maxRetries})`);
                updateStatus(`未找到积分按钮，正在重试 (${retryCount + 1}/${maxRetries})...`);
                setTimeout(() => {
                    getRewardsData(callback, retryCount + 1, maxRetries);
                }, 2000);
            } else {
                enableFallbackSearchMode('未找到积分按钮，无法从侧栏获取积分，将按 ' + config.fallbackSearchCount + ' 次搜索');
                if (callback) callback();
            }
        }
    }

    function startResting() {
        searchState.needRest = false;
        currentProgress.noProgressCount = 0;
        updateStatus(`连续 ${config.maxNoProgressCount} 次搜索无进度，休息 ${config.restTime / 60} 分钟后继续`);
        startCountdown(config.restTime, 'resting', () => {
            updateStatus('休息结束，继续搜索');
            setTimeout(performNextSearch, 1000);
        });
    }

    function generateRandomSuffix() {
        const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
        const len = Math.floor(Math.random() * 3) + 2;
        let suffix = '';
        for (let i = 0; i < len; i++) {
            suffix += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        return suffix;
    }

    function isFallbackMode() {
        return mainPageSearchTerms.length > 0 &&
            mainPageSearchTerms.every(t => fallbackSearchTerms.includes(t)) &&
            iframeSearchTerms.length === 0;
    }

    function getSearchTerm() {
        let availableMainTerms = mainPageSearchTerms.filter(term => !usedSearchTerms.includes(term));
        let availableIframeTerms = iframeSearchTerms.filter(term => !usedSearchTerms.includes(term));
        if (availableMainTerms.length === 0 && availableIframeTerms.length === 0 &&
            (mainPageSearchTerms.length > 0 || iframeSearchTerms.length > 0)) {
            console.log('所有搜索词已用完，重置已使用列表');
            usedSearchTerms = [];
            availableMainTerms = [...mainPageSearchTerms];
            availableIframeTerms = [...iframeSearchTerms];
        }
        if (availableMainTerms.length > 0) {
            const randomIndex = Math.floor(Math.random() * availableMainTerms.length);
            const baseTerm = availableMainTerms[randomIndex];
            const term = isFallbackMode() ? `${baseTerm} ${generateRandomSuffix()}` : baseTerm;
            usedSearchTerms.push(baseTerm);
            console.log(`选择搜索词: ${term} (主页面，还有 ${availableMainTerms.length - 1} 个未使用)`);
            return {
                term: term,
                source: isFallbackMode() ? '保底' : '主页面'
            };
        } else if (availableIframeTerms.length > 0) {
            const randomIndex = Math.floor(Math.random() * availableIframeTerms.length);
            const term = availableIframeTerms[randomIndex];
            usedSearchTerms.push(term);
            console.log(`选择搜索词: ${term} (iframe，还有 ${availableIframeTerms.length - 1} 个未使用)`);
            return {
                term: term,
                source: 'iframe'
            };
        }
        return null;
    }

    function performSearch(term) {
        if (!term) return false;
        // 输入框多候选选择器兜底，防止必应改版后 id 变化导致找不到搜索框
        const searchBox = document.querySelector('#sb_form_q')
            || document.querySelector('input[name="q"]')
            || document.querySelector('textarea[name="q"]')
            || document.querySelector('#sb_form_q[name="q"]');
        if (!searchBox) {
            console.log('[RewardsHelper] 未找到搜索框');
            return false;
        }
        try {
            searchBox.focus();
            searchBox.value = term;
            // 派发 input/change 事件，让必应自身的 JS 监听器感知到填词
            searchBox.dispatchEvent(new Event('input', { bubbles: true }));
            searchBox.dispatchEvent(new Event('change', { bubbles: true }));

            // 提交方式一：表单 submit
            const searchForm = document.querySelector('#sb_form')
                || searchBox.closest('form');
            if (searchForm && typeof searchForm.submit === 'function') {
                try {
                    searchForm.submit();
                    return true;
                } catch (e) {
                    console.log('表单 submit 失败，尝试模拟回车:', e.message);
                }
            }

            // 提交方式二：在输入框上模拟按下回车（部分页面拦截 submit 但响应回车）
            try {
                searchBox.setAttribute('data-nextd', term);
                const enterOpts = {
                    key: 'Enter', code: 'Enter', keyCode: 13, which: 13,
                    bubbles: true, cancelable: true
                };
                searchBox.dispatchEvent(new KeyboardEvent('keydown', enterOpts));
                searchBox.dispatchEvent(new KeyboardEvent('keypress', enterOpts));
                searchBox.dispatchEvent(new KeyboardEvent('keyup', enterOpts));
                return true;
            } catch (e2) {
                console.log('模拟回车失败，尝试 URL 导航:', e2.message);
            }

            // 提交方式三：直接 URL 导航作为最后兜底
            try {
                const base = (window.location.origin || 'https://cn.bing.com');
                window.location.href = base + '/search?q=' + encodeURIComponent(term);
                return true;
            } catch (e3) {
                console.log('URL 导航失败:', e3.message);
                return false;
            }
        } catch (e) {
            console.log('搜索执行出错:', e.message);
            return false;
        }
    }

    function simulateScrolling(callback) {
        updateStatus('正在滚动页面...');
        searchState.currentAction = 'scrolling';
        startCountdown(config.scrollTime, 'scrolling', callback);
        const scrollInterval = setInterval(() => {
            const scrollAmount = Math.floor(Math.random() * 300) + 100;
            const scrollDirection = Math.random() > 0.3 ? 1 : -1;
            window.scrollBy(0, scrollAmount * scrollDirection);
            if (searchState.currentAction !== 'scrolling') {
                clearInterval(scrollInterval);
            }
        }, 1000);
        setTimeout(() => {
            clearInterval(scrollInterval);
        }, config.scrollTime * 1000);
    }

    function advanceFallbackProgress() {
        if (!searchState.fallbackMode) {
            enableFallbackSearchMode('无法从侧栏获取积分，将按 ' + config.fallbackSearchCount + ' 次搜索');
        }
        currentProgress.current += 1;
        currentProgress.lastChecked = currentProgress.current;
        if (currentProgress.current >= currentProgress.total) {
            currentProgress.completed = true;
        }
        updateProgressDisplay();
        // 强制写盘：fallback 模式下每次搜索都会触发页面导航，必须在导航前把新进度落到 localStorage，
        // 否则脚本重载后恢复的还是旧值，进度会永远卡住。不依赖 isSearching 标志。
        saveState();
    }

    function checkProgress(callback) {
        updateStatus('正在检查搜索进度...');
        searchState.currentAction = 'checking';
        if (openRewardsSidebar()) {
            setTimeout(() => {
                getDataFromIframe();
                getSearchTermsFromMainDoc();
                if (!currentProgress.total && !currentProgress.completed) {
                    enableFallbackSearchMode('无法从侧栏获取积分，将按 ' + config.fallbackSearchCount + ' 次搜索');
                }
                if (currentProgress.completed) {
                    showCompletionNotification();
                    updateStatus('搜索任务已完成！');
                    stopAutomatedSearch();
                    return;
                }
                if (searchState.needRest && !searchState.fallbackMode) {
                    startResting();
                } else if (callback) {
                    callback();
                }
            }, 1500);
        } else {
            if (!currentProgress.total && !currentProgress.completed) {
                enableFallbackSearchMode('无法打开侧边栏检查进度，将按 ' + config.fallbackSearchCount + ' 次搜索');
            }
            updateStatus('无法打开侧边栏检查进度，已按次数继续');
            if (callback) callback();
        }
    }

    function waitForNextSearch() {
        updateStatus('等待下一次搜索...');
        startCountdown(config.waitTime, 'waiting', performNextSearch);
    }

    function performNextSearch() {
        if (!isSearching) return;
        const remainingSearches = currentProgress.total - currentProgress.current;
        if (remainingSearches <= 0 || currentProgress.completed) {
            showCompletionNotification();
            updateStatus('搜索任务已完成！');
            stopAutomatedSearch();
            return;
        }
        updateStatus('获取最新搜索词...');
        getSearchTermsFromMainDoc();
        const searchTermObj = getSearchTerm();
        if (!searchTermObj) {
            updateStatus('没有可用的搜索词，获取数据...');
            getRewardsData(() => {
                ensureFallbackSearchTerms();
                const newSearchTermObj = getSearchTerm();
                if (newSearchTermObj) {
                    setTimeout(performNextSearch, 1000);
                } else {
                    updateStatus('无法获取搜索词，停止搜索');
                    stopAutomatedSearch();
                }
            });
            return;
        }
        const { term, source } = searchTermObj;
        updateStatus(`正在搜索: ${term} (${source}搜索词) [剩余:${remainingSearches}]`);
        const useFallbackCount = searchState.fallbackMode || !currentProgress.total;
        if (useFallbackCount) {
            advanceFallbackProgress();
        }
        if (performSearch(term)) {
            setTimeout(() => {
                simulateScrolling(() => {
                    checkProgress(() => {
                        waitForNextSearch();
                    });
                });
            }, 2000);
        } else {
            if (useFallbackCount && currentProgress.current > 0) {
                currentProgress.current -= 1;
                currentProgress.lastChecked = currentProgress.current;
                currentProgress.completed = false;
                updateProgressDisplay();
                updateAndSaveState();
            }
            updateStatus('搜索失败，请检查网页状态');
            setTimeout(performNextSearch, 3000);
        }
    }

    function startAutomatedSearch() {
        if (mainPageSearchTerms.length === 0 && iframeSearchTerms.length === 0) {
            updateStatus('获取搜索词中...');
            getRewardsData(() => {
                if (mainPageSearchTerms.length === 0 && iframeSearchTerms.length === 0) {
                    ensureFallbackSearchTerms();
                }
                if (mainPageSearchTerms.length === 0 && iframeSearchTerms.length === 0) {
                    alert('没有搜索词，无法开始搜索');
                    return;
                }
                startSearchProcess();
            });
        } else {
            startSearchProcess();
        }
    }

    function startSearchProcess() {
        isSearching = true;
        searchState.needRest = false;
        currentProgress.noProgressCount = 0;
        usedSearchTerms = [];
        document.getElementById('start-search-btn').textContent = '停止搜索';
        document.getElementById('start-search-btn').style.backgroundColor = '#d83b01';
        // 启动前应用手动填写的“已完成次数”，避免跨域读不到侧栏时从0重搜
        try {
            const doneInput = document.getElementById('done-count');
            if (doneInput) {
                const done = Math.max(0, parseInt(doneInput.value) || 0);
                if (done > currentProgress.current) {
                    currentProgress.current = done;
                    currentProgress.lastChecked = done;
                    console.log('应用手动完成的搜索次数: ' + done);
                }
            }
        } catch (e) { /* ignore */ }
        if (!currentProgress.total && !currentProgress.completed) {
            enableFallbackSearchMode('无法从侧栏获取积分，将按 ' + config.fallbackSearchCount + ' 次搜索');
        }
        updateStatus(searchState.fallbackMode
            ? `无法从侧栏获取积分，开始按 ${config.fallbackSearchCount} 次搜索`
            : '自动搜索已开始...');
        saveState();
        const remainingSearches = currentProgress.total - currentProgress.current;
        if (remainingSearches <= 0 || currentProgress.completed) {
            updateStatus('搜索任务已完成！');
            stopAutomatedSearch();
            return;
        }
        performNextSearch();
    }

    function restoreState() {
        const savedState = loadState();
        if (savedState && savedState.isSearching) {
            currentProgress = savedState.currentProgress || currentProgress;
            searchState.fallbackMode = !!savedState.fallbackMode;
            usedSearchTerms = savedState.usedSearchTerms || [];
            mainPageSearchTerms = savedState.mainPageSearchTerms || [];
            iframeSearchTerms = savedState.iframeSearchTerms || [];
            updateProgressDisplay();
            updateStatus('检测到之前的搜索任务，正在恢复...');
            setTimeout(() => {
                if (!currentProgress.completed) {
                    console.log('恢复搜索状态，继续之前的搜索任务');
                    startSearchProcess();
                } else {
                    updateStatus('之前的搜索任务已完成');
                    clearState();
                }
            }, 3000);
            return true;
        }
        return false;
    }

    function updateAndSaveState() {
        if (isSearching) {
            saveState();
        }
    }

    function stopAutomatedSearch() {
        if (countdownTimer) {
            clearInterval(countdownTimer);
            countdownTimer = null;
        }
        isSearching = false;
        searchState.currentAction = 'idle';
        searchState.needRest = false;
        if (searchState.fallbackMode) {
            currentProgress.current = 0;
            currentProgress.total = 0;
            currentProgress.lastChecked = 0;
            currentProgress.completed = false;
            searchState.fallbackMode = false;
            updateProgressDisplay();
        }
        currentProgress.noProgressCount = 0;
        usedSearchTerms = [];
        updateCountdown(0, '');
        clearState();
        document.getElementById('start-search-btn').textContent = '开始自动搜索';
        document.getElementById('start-search-btn').style.backgroundColor = '#0078d4';
        updateStatus('搜索已停止');
    }

    function showCompletionNotification() {
        const notification = document.createElement('div');
        notification.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            background-color: #0078d4;
            color: white;
            padding: 20px;
            border-radius: 5px;
            box-shadow: 0 4px 8px rgba(0,0,0,0.2);
            z-index: 10001;
            text-align: center;
            font-size: 16px;
        `;
        const notifTitle = document.createElement('div');
        notifTitle.style.cssText = 'font-weight: bold; margin-bottom: 10px; font-size: 18px;';
        notifTitle.textContent = '任务完成！';
        notification.appendChild(notifTitle);
        const notifBody = document.createElement('div');
        notifBody.textContent = `已完成所有 ${currentProgress.total} 次搜索任务`;
        notification.appendChild(notifBody);
        const closeBtn2 = document.createElement('button');
        closeBtn2.id = 'notification-close';
        closeBtn2.textContent = '关闭';
        closeBtn2.style.cssText = 'margin-top: 15px; padding: 5px 15px; background-color: white; color: #0078d4; border: none; border-radius: 3px; cursor: pointer;';
        notification.appendChild(closeBtn2);
        document.body.appendChild(notification);
        document.getElementById('notification-close').addEventListener('click', function () {
            notification.remove();
        });
        setTimeout(() => {
            if (document.body.contains(notification)) {
                notification.remove();
            }
        }, 10000);
    }

    function startCountdown(seconds, action, callback) {
        if (countdownTimer) {
            clearInterval(countdownTimer);
            countdownTimer = null;
        }
        searchState.currentAction = action;
        searchState.countdown = seconds;
        updateCountdown(seconds, action);
        countdownTimer = setInterval(() => {
            searchState.countdown--;
            updateCountdown(searchState.countdown, action);
            if (searchState.countdown <= 0) {
                clearInterval(countdownTimer);
                countdownTimer = null;
                if (callback) callback();
            }
        }, 1000);
    }

    function applyTheme() {
        const theme = getTheme();
        const container = document.getElementById('rewards-helper-container');
        if (!container) return;
        container.style.backgroundColor = theme.bg;
        container.style.color = theme.text;
        container.style.borderColor = theme.border;
        const header = container.querySelector('div');
        if (header) header.style.borderBottomColor = theme.border;
        const status = document.getElementById('search-status');
        if (status) status.style.color = theme.textSecondary;
        const cd = document.getElementById('countdown');
        if (cd) cd.style.color = theme.accent;
        const configSection = document.getElementById('rewards-config-section');
        if (configSection) configSection.style.borderTopColor = theme.border;
        container.querySelectorAll('input[type="number"]').forEach(input => {
            input.style.background = theme.inputBg;
            input.style.color = theme.text;
            input.style.borderColor = theme.inputBorder;
        });
        const btn = document.getElementById('start-search-btn');
        if (btn && !isSearching) {
            btn.style.backgroundColor = theme.accent;
        }
    }

    window.addEventListener('load', function () {
        console.log('Microsoft Rewards 助手已加载');
        createUI();
        applyCollapseState();
        const observer = new MutationObserver(() => applyTheme());
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-darkmode'] });
        observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
        window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
        setTimeout(() => {
            const restored = restoreState();
            if (!restored) {
                setTimeout(() => {
                    getRewardsData();
                }, 1000);
            }
        }, 1000);
    });
})();
