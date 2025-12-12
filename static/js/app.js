class GitHubDashboard {
    constructor() {
        this.repositories = [];
        this.charts = new Map();
        this.init();
    }

    init() {
        this.setupEventListeners();
        this.updateDaysValue();
    }

    setupEventListeners() {
        // Days range slider
        const daysRange = document.getElementById('daysRange');
        daysRange.addEventListener('input', () => this.updateDaysValue());
        
        // Fetch repository button
        document.getElementById('fetchRepo').addEventListener('click', () => this.fetchRepository());
        
        // Clear all button
        document.getElementById('clearAll').addEventListener('click', () => this.clearAll());
        
        // Enter key support
        document.getElementById('repoUrl').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.fetchRepository();
        });
    }

    updateDaysValue() {
        const daysRange = document.getElementById('daysRange');
        const daysValue = document.getElementById('daysValue');
        daysValue.textContent = daysRange.value;
    }

    async fetchRepository() {
        const repoUrl = document.getElementById('repoUrl').value.trim();
        const days = parseInt(document.getElementById('daysRange').value);
        
        if (!repoUrl) {
            this.showError('Please enter a GitHub repository URL');
            return;
        }
        
        try {
            // Show loading
            this.showLoading();
            
            // Get all branches
            const branchesData = await this.fetchAPI('/api/get_all_branches', {
                repo_url: repoUrl
            });
            
            // Get timeline for all branches
            const branchNames = branchesData.branches.map(b => b.name);
            const timelineData = await this.fetchAPI('/api/get_multiple_branches_timeline', {
                repo_url: repoUrl,
                branch_names: JSON.stringify(branchNames),
                days: days
            });
            
            // Add repository to dashboard
            this.addRepository(repoUrl, branchesData, timelineData);
            
            // Clear input
            document.getElementById('repoUrl').value = '';
            
        } catch (error) {
            this.showError(error.message || 'Failed to fetch repository data');
        } finally {
            this.hideLoading();
        }
    }

    async fetchAPI(endpoint, data) {
        const formData = new FormData();
        Object.keys(data).forEach(key => formData.append(key, data[key]));
        
        const response = await fetch(endpoint, {
            method: 'POST',
            body: formData
        });
        
        if (!response.ok) {
            const error = await response.json();
            throw new Error(error.detail || 'API request failed');
        }
        
        return await response.json();
    }

    addRepository(repoUrl, branchesData, timelineData) {
        const repoId = `repo-${Date.now()}`;
        const repoComponent = this.createRepoComponent(repoId, repoUrl, branchesData, timelineData);
        
        document.getElementById('dashboard').appendChild(repoComponent);
        this.renderChart(repoId, timelineData);
        this.setupBranchInteractions(repoId, timelineData);
        
        // Scroll to new component
        repoComponent.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    createRepoComponent(repoId, repoUrl, branchesData, timelineData) {
        const repoName = this.extractRepoName(repoUrl);
        const defaultBranch = branchesData.default_branch;
        
        // Calculate total commits across all branches
        const totalCommits = timelineData.branches.reduce((sum, branch) => sum + branch.total_commits, 0);
        
        const component = document.createElement('div');
        component.className = 'repo-component';
        component.id = repoId;
        
        component.innerHTML = `
            <div class="repo-header">
                <h3>
                    <i class="fab fa-github"></i>
                    ${repoName}
                </h3>
                <div class="repo-meta">
                    <span>${timelineData.days_analyzed} days timeline</span>
                    <div class="repo-actions">
                        <button class="repo-btn export-btn" title="Export Data">
                            <i class="fas fa-download"></i>
                        </button>
                        <button class="repo-btn remove-btn" title="Remove Repository">
                            <i class="fas fa-times"></i>
                        </button>
                    </div>
                </div>
            </div>
            
            <div class="repo-stats">
                <div class="stat-item">
                    <span class="stat-value">${branchesData.branches.length}</span>
                    <span class="stat-label">Branches</span>
                </div>
                <div class="stat-item">
                    <span class="stat-value">${totalCommits}</span>
                    <span class="stat-label">Total Commits</span>
                </div>
                <div class="stat-item">
                    <span class="stat-value">${defaultBranch}</span>
                    <span class="stat-label">Default Branch</span>
                </div>
            </div>
            
            <div class="chart-container">
                <canvas id="${repoId}-chart"></canvas>
            </div>
            
            <div class="branches-container">
                ${timelineData.branches.map(branch => `
                    <div class="branch-item" data-branch="${branch.branch}">
                        <div class="branch-header">
                            <div class="branch-name">
                                <i class="fas fa-code-branch"></i>
                                ${branch.branch}
                                ${branch.branch === defaultBranch ? 
                                    '<span class="branch-default">Default</span>' : ''}
                            </div>
                            <div class="branch-commits">
                                ${branch.total_commits} commits
                            </div>
                        </div>
                        <div class="branch-details" style="display: none;">
                            <div class="commits-summary">
                                <strong>Recent Commits:</strong>
                                <ul class="commit-list">
                                    ${branch.commits.slice(0, 5).map(commit => `
                                        <li class="commit-item">
                                            <a href="${commit.html_url}" target="_blank" 
                                               class="commit-sha" title="View commit on GitHub">
                                                ${commit.sha}
                                            </a>
                                            <span class="commit-message" title="${commit.message}">
                                                ${this.truncateText(commit.message, 60)}
                                            </span>
                                            <span class="commit-date">
                                                ${this.formatDate(commit.date)}
                                            </span>
                                        </li>
                                    `).join('')}
                                </ul>
                                ${branch.commits.length > 5 ? 
                                    `<small>+ ${branch.commits.length - 5} more commits</small>` : ''}
                            </div>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
        
        // Add event listeners for buttons
        component.querySelector('.remove-btn').addEventListener('click', () => {
            this.removeRepository(repoId);
        });
        
        component.querySelector('.export-btn').addEventListener('click', () => {
            this.exportRepositoryData(repoUrl, timelineData);
        });
        
        return component;
    }

    renderChart(repoId, timelineData) {
        const canvas = document.getElementById(`${repoId}-chart`);
        if (!canvas) return;
        
        const ctx = canvas.getContext('2d');
        
        // Prepare data for chart
        const branches = timelineData.branches;
        const dates = this.getDateRange(
            timelineData.days_analyzed,
            branches[0]?.timeline || []
        );
        
        // Create datasets for each branch
        const datasets = branches.map((branch, index) => {
            const color = this.getColor(index);
            const data = dates.map(date => {
                const timelineItem = branch.timeline.find(item => item.date === date);
                return timelineItem ? timelineItem.commits_count : 0;
            });
            
            return {
                label: branch.branch,
                data: data,
                borderColor: color,
                backgroundColor: `${color}20`,
                borderWidth: 2,
                fill: true,
                tension: 0.4,
                pointRadius: 3,
                pointHoverRadius: 6
            };
        });
        
        // Destroy existing chart if it exists
        if (this.charts.has(repoId)) {
            this.charts.get(repoId).destroy();
        }
        
        // Create new chart
        const chart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: dates.map(date => this.formatChartDate(date)),
                datasets: datasets
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: 'top',
                        labels: {
                            padding: 20,
                            usePointStyle: true
                        }
                    },
                    tooltip: {
                        mode: 'index',
                        intersect: false,
                        callbacks: {
                            title: (items) => this.formatDate(items[0].label),
                            label: (context) => {
                                const branch = context.dataset.label;
                                const commits = context.raw;
                                return `${branch}: ${commits} commit${commits !== 1 ? 's' : ''}`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        grid: {
                            display: false
                        },
                        ticks: {
                            maxTicksLimit: 8,
                            callback: (value, index) => {
                                if (index % Math.floor(dates.length / 8) === 0) {
                                    return this.formatChartDate(dates[index]);
                                }
                                return '';
                            }
                        }
                    },
                    y: {
                        beginAtZero: true,
                        ticks: {
                            precision: 0
                        },
                        title: {
                            display: true,
                            text: 'Number of Commits'
                        }
                    }
                },
                interaction: {
                    intersect: false,
                    mode: 'index'
                },
                animation: {
                    duration: 1000,
                    easing: 'easeInOutQuart'
                }
            }
        });
        
        this.charts.set(repoId, chart);
    }

    setupBranchInteractions(repoId, timelineData) {
        const repoElement = document.getElementById(repoId);
        const branchItems = repoElement.querySelectorAll('.branch-item');
        
        branchItems.forEach(item => {
            const branchName = item.dataset.branch;
            const branchData = timelineData.branches.find(b => b.branch === branchName);
            
            item.addEventListener('click', () => {
                const details = item.querySelector('.branch-details');
                const isVisible = details.style.display !== 'none';
                
                // Toggle visibility
                details.style.display = isVisible ? 'none' : 'block';
                item.classList.toggle('active', !isVisible);
                
                // Update icon
                const icon = item.querySelector('.fa-code-branch');
                if (icon) {
                    icon.className = isVisible ? 'fas fa-code-branch' : 'fas fa-code-branch fa-rotate-90';
                }
            });
        });
    }

    extractRepoName(url) {
        try {
            const urlObj = new URL(url);
            return urlObj.pathname.substring(1);
        } catch {
            return url.replace('https://github.com/', '');
        }
    }

    getDateRange(days, timeline) {
        if (timeline.length > 0) {
            return timeline.map(item => item.date);
        }
        
        // Generate date range if no timeline data
        const dates = [];
        const end = new Date();
        const start = new Date();
        start.setDate(start.getDate() - days);
        
        for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
            dates.push(d.toISOString().split('T')[0]);
        }
        
        return dates;
    }

    getColor(index) {
        const colors = [
            '#667eea', '#764ba2', '#f093fb', '#4facfe', '#00f2fe',
            '#43e97b', '#38f9d7', '#fa709a', '#fee140', '#a8edea'
        ];
        return colors[index % colors.length];
    }

    formatDate(dateString) {
        return luxon.DateTime.fromISO(dateString).toFormat('MMM dd, yyyy');
    }

    formatChartDate(dateString) {
        return luxon.DateTime.fromISO(dateString).toFormat('MMM dd');
    }

    truncateText(text, maxLength) {
        if (text.length <= maxLength) return text;
        return text.substring(0, maxLength) + '...';
    }

    exportRepositoryData(repoUrl, data) {
        const repoName = this.extractRepoName(repoUrl).replace(/\//g, '_');
        const jsonStr = JSON.stringify(data, null, 2);
        const blob = new Blob([jsonStr], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        
        const a = document.createElement('a');
        a.href = url;
        a.download = `${repoName}_commits_data.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    removeRepository(repoId) {
        const repoElement = document.getElementById(repoId);
        if (repoElement) {
            repoElement.style.transform = 'scale(0.95)';
            repoElement.style.opacity = '0.5';
            
            setTimeout(() => {
                repoElement.remove();
                if (this.charts.has(repoId)) {
                    this.charts.get(repoId).destroy();
                    this.charts.delete(repoId);
                }
            }, 300);
        }
    }

    clearAll() {
        const dashboard = document.getElementById('dashboard');
        dashboard.innerHTML = '';
        
        // Destroy all charts
        this.charts.forEach(chart => chart.destroy());
        this.charts.clear();
    }

    showLoading() {
        document.getElementById('loading').style.display = 'block';
    }

    hideLoading() {
        document.getElementById('loading').style.display = 'none';
    }

    showError(message) {
        const errorContainer = document.getElementById('errorContainer');
        errorContainer.innerHTML = `
            <strong><i class="fas fa-exclamation-circle"></i> Error:</strong>
            <p>${message}</p>
        `;
        errorContainer.style.display = 'block';
        
        setTimeout(() => {
            errorContainer.style.display = 'none';
        }, 5000);
    }
}

// Initialize the dashboard when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    window.dashboard = new GitHubDashboard();
});