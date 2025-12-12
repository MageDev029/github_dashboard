class GitHubDashboard {
    constructor() {
        this.repositories = [];
        this.charts = new Map();
        this.repoIndex = 1; // Counter for repository numbering
        this.init();
    }

    init() {
        this.setupEventListeners();
        this.updateDaysValue();
        this.setupSorting();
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

    setupSorting() {
        // Sorting dropdown
        document.getElementById('sortType').addEventListener('change', (e) => {
            this.sortRepositories(e.target.value);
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
            
            // Validate GitHub URL
            if (!this.isValidGitHubUrl(repoUrl)) {
                throw new Error('Please enter a valid GitHub repository URL (e.g., https://github.com/owner/repo)');
            }
            
            // Get all branches
            const branchesData = await this.fetchAPI('/api/get_all_branches', {
                repo_url: repoUrl
            });
            
            if (!branchesData.branches || branchesData.branches.length === 0) {
                throw new Error('No branches found in this repository');
            }
            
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
        const repoComponent = this.createRepoComponent(repoId, repoUrl, branchesData, timelineData, this.repoIndex);
        
        // Add to the beginning of dashboard (newest on top)
        const dashboard = document.getElementById('dashboard');
        if (dashboard.firstChild) {
            dashboard.insertBefore(repoComponent, dashboard.firstChild);
        } else {
            dashboard.appendChild(repoComponent);
        }
        
        // Store repository data
        const repoData = {
            id: repoId,
            url: repoUrl,
            name: this.extractRepoName(repoUrl),
            branchesData,
            timelineData,
            index: this.repoIndex,
            totalCommits: timelineData.branches.reduce((sum, branch) => sum + branch.total_commits, 0),
            branchCount: branchesData.branches.length,
            addedTime: Date.now()
        };
        
        this.repositories.unshift(repoData); // Add to beginning
        
        // Render chart
        setTimeout(() => {
            this.renderChart(repoId, timelineData);
            this.setupBranchInteractions(repoId, timelineData);
        }, 100);
        
        // Increment index for next repository
        this.repoIndex++;
        
        // Scroll to new component with smooth animation
        setTimeout(() => {
            repoComponent.scrollIntoView({ 
                behavior: 'smooth', 
                block: 'start'
            });
        }, 200);
        
        // Update stats
        this.updateDashboardStats();
    }

    createRepoComponent(repoId, repoUrl, branchesData, timelineData, index) {
        const repoName = this.extractRepoName(repoUrl);
        const defaultBranch = branchesData.default_branch;
        const totalCommits = timelineData.branches.reduce((sum, branch) => sum + branch.total_commits, 0);
        
        const component = document.createElement('div');
        component.className = 'repo-component';
        component.id = repoId;
        component.dataset.index = index;
        
        component.innerHTML = `
            <div class="repo-header" data-index="${index}">
                <div class="repo-header-main">
                    <div class="repo-title">
                        <span class="repo-index">${index}</span>
                        <div class="repo-title-content">
                            <h3>
                                <i class="fab fa-github"></i>
                                <a href="${repoUrl}" target="_blank" class="repo-link">${repoName}</a>
                            </h3>
                            <div class="repo-subtitle">
                                <span class="repo-date-range">
                                    <i class="fas fa-calendar-alt"></i>
                                    ${this.formatDateRange(timelineData)}
                                </span>
                                <span class="repo-days">
                                    <i class="fas fa-chart-line"></i>
                                    ${timelineData.days_analyzed} days analysis
                                </span>
                            </div>
                        </div>
                    </div>
                    <div class="repo-actions">
                        <button class="repo-btn expand-btn" title="Expand/Collapse">
                            <i class="fas fa-chevron-down"></i>
                        </button>
                        <button class="repo-btn export-btn" title="Export Data">
                            <i class="fas fa-download"></i>
                        </button>
                        <button class="repo-btn remove-btn" title="Remove Repository">
                            <i class="fas fa-times"></i>
                        </button>
                    </div>
                </div>
            </div>
            
            <div class="repo-content">
                <div class="repo-stats-grid">
                    <div class="stat-card">
                        <div class="stat-icon">
                            <i class="fas fa-code-branch"></i>
                        </div>
                        <div class="stat-content">
                            <div class="stat-value">${branchesData.branches.length}</div>
                            <div class="stat-label">Branches</div>
                        </div>
                    </div>
                    
                    <div class="stat-card">
                        <div class="stat-icon">
                            <i class="fas fa-code-commit"></i>
                        </div>
                        <div class="stat-content">
                            <div class="stat-value">${totalCommits}</div>
                            <div class="stat-label">Total Commits</div>
                        </div>
                    </div>
                    
                    <div class="stat-card">
                        <div class="stat-icon">
                            <i class="fas fa-star"></i>
                        </div>
                        <div class="stat-content">
                            <div class="stat-value">${defaultBranch}</div>
                            <div class="stat-label">Default Branch</div>
                        </div>
                    </div>
                    
                    <div class="stat-card">
                        <div class="stat-icon">
                            <i class="fas fa-tachometer-alt"></i>
                        </div>
                        <div class="stat-content">
                            <div class="stat-value">${this.calculateAvgCommitsPerDay(timelineData).toFixed(1)}</div>
                            <div class="stat-label">Commits/Day</div>
                        </div>
                    </div>
                </div>
                
                <div class="chart-section">
                    <h4><i class="fas fa-chart-area"></i> Commit Activity Timeline</h4>
                    <div class="chart-container">
                        <canvas id="${repoId}-chart"></canvas>
                    </div>
                </div>
                
                <div class="branches-section">
                    <div class="section-header">
                        <h4><i class="fas fa-project-diagram"></i> Branch Details</h4>
                        <span class="section-subtitle">Click on any branch to view commits</span>
                    </div>
                    <div class="branches-container">
                        ${timelineData.branches.map(branch => `
                            <div class="branch-item" data-branch="${branch.branch}">
                                <div class="branch-header">
                                    <div class="branch-info">
                                        <div class="branch-name">
                                            <i class="fas fa-code-branch"></i>
                                            <span class="branch-name-text">${branch.branch}</span>
                                            ${branch.branch === defaultBranch ? 
                                                '<span class="branch-badge branch-default">Default</span>' : ''}
                                            ${branch.total_commits === 0 ? 
                                                '<span class="branch-badge branch-empty">No commits</span>' : ''}
                                        </div>
                                        <div class="branch-stats">
                                            <span class="branch-stat">
                                                <i class="fas fa-code-commit"></i>
                                                <strong>${branch.total_commits}</strong> commits
                                            </span>
                                            <span class="branch-stat">
                                                <i class="fas fa-user"></i>
                                                ${this.getUniqueAuthors(branch.commits)} authors
                                            </span>
                                            <span class="branch-stat">
                                                <i class="fas fa-calendar"></i>
                                                ${branch.commits.length > 0 ? 
                                                    this.formatDate(branch.commits[0].date_short) : 'N/A'}
                                            </span>
                                        </div>
                                    </div>
                                    <div class="branch-actions">
                                        <span class="branch-toggle">
                                            <i class="fas fa-chevron-right"></i>
                                        </span>
                                    </div>
                                </div>
                                <div class="branch-details">
                                    ${branch.total_commits > 0 ? `
                                        <div class="commits-timeline">
                                            <div class="timeline-header">
                                                <h5><i class="fas fa-history"></i> Recent Commits (Last 10)</h5>
                                                <a href="${repoUrl}/commits/${branch.branch}" target="_blank" class="view-all-btn">
                                                    View all commits <i class="fas fa-external-link-alt"></i>
                                                </a>
                                            </div>
                                            <div class="timeline-content">
                                                ${branch.commits.slice(0, 10).map((commit, idx) => `
                                                    <div class="timeline-item" data-commit="${commit.sha}">
                                                        <div class="timeline-marker">
                                                            <div class="marker-dot"></div>
                                                            ${idx < Math.min(9, branch.commits.length - 1) ? 
                                                                '<div class="timeline-line"></div>' : ''}
                                                        </div>
                                                        <div class="timeline-card">
                                                            <a href="${commit.html_url}" target="_blank" class="commit-card-link">
                                                                <div class="commit-header">
                                                                    <span class="commit-sha">${commit.sha}</span>
                                                                    <span class="commit-date">
                                                                        <i class="fas fa-clock"></i>
                                                                        ${this.formatDateTime(commit.date)}
                                                                    </span>
                                                                </div>
                                                                <div class="commit-message" title="${commit.message}">
                                                                    ${this.truncateText(commit.message, 120)}
                                                                </div>
                                                                <div class="commit-footer">
                                                                    <span class="commit-author">
                                                                        <i class="fas fa-user"></i>
                                                                        ${commit.author}
                                                                    </span>
                                                                    <span class="commit-branch">
                                                                        <i class="fas fa-code-branch"></i>
                                                                        ${branch.branch}
                                                                    </span>
                                                                </div>
                                                            </a>
                                                        </div>
                                                    </div>
                                                `).join('')}
                                            </div>
                                            ${branch.commits.length > 10 ? `
                                                <div class="timeline-footer">
                                                    <div class="more-commits">
                                                        <i class="fas fa-ellipsis-h"></i>
                                                        ${branch.commits.length - 10} more commits in this branch
                                                    </div>
                                                </div>
                                            ` : ''}
                                        </div>
                                    ` : `
                                        <div class="no-commits">
                                            <i class="fas fa-inbox"></i>
                                            <p>No commits found in this branch for the selected time period</p>
                                        </div>
                                    `}
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>
            </div>
        `;
        
        // Add event listeners
        const expandBtn = component.querySelector('.expand-btn');
        const repoContent = component.querySelector('.repo-content');
        
        expandBtn.addEventListener('click', () => {
            const isExpanded = repoContent.style.display !== 'none';
            repoContent.style.display = isExpanded ? 'none' : 'block';
            expandBtn.querySelector('i').className = isExpanded ? 'fas fa-chevron-down' : 'fas fa-chevron-up';
            component.classList.toggle('collapsed', isExpanded);
        });
        
        component.querySelector('.remove-btn').addEventListener('click', (e) => {
            e.stopPropagation();
            this.removeRepository(repoId);
        });
        
        component.querySelector('.export-btn').addEventListener('click', (e) => {
            e.stopPropagation();
            this.exportRepositoryData(repoUrl, timelineData);
        });
        
        // Initialize as expanded
        repoContent.style.display = 'block';
        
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
        
        // Sort branches by total commits (most active first)
        const sortedBranches = [...branches].sort((a, b) => b.total_commits - a.total_commits);
        
        // Create datasets for each branch
        const datasets = sortedBranches.slice(0, 8).map((branch, index) => {
            const color = this.getColor(index);
            const data = dates.map(date => {
                const timelineItem = branch.timeline.find(item => item.date === date);
                return timelineItem ? timelineItem.commits_count : 0;
            });
            
            return {
                label: branch.branch,
                data: data,
                borderColor: color,
                backgroundColor: this.hexToRGBA(color, 0.1),
                borderWidth: 2,
                fill: true,
                tension: 0.3,
                pointRadius: 2,
                pointHoverRadius: 5,
                pointBackgroundColor: color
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
                            padding: 15,
                            usePointStyle: true,
                            font: {
                                size: 11
                            },
                            boxWidth: 10
                        }
                    },
                    tooltip: {
                        mode: 'index',
                        intersect: false,
                        backgroundColor: 'rgba(0, 0, 0, 0.8)',
                        titleFont: {
                            size: 12
                        },
                        bodyFont: {
                            size: 11
                        },
                        padding: 12,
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
                            color: 'rgba(0, 0, 0, 0.05)'
                        },
                        ticks: {
                            maxTicksLimit: 10,
                            font: {
                                size: 10
                            },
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
                            precision: 0,
                            font: {
                                size: 10
                            }
                        },
                        grid: {
                            color: 'rgba(0, 0, 0, 0.05)'
                        },
                        title: {
                            display: true,
                            text: 'Commits',
                            font: {
                                size: 12,
                                weight: 'bold'
                            }
                        }
                    }
                },
                interaction: {
                    intersect: false,
                    mode: 'index'
                },
                animations: {
                    tension: {
                        duration: 1000,
                        easing: 'linear'
                    }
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
            const toggleBtn = item.querySelector('.branch-toggle');
            const details = item.querySelector('.branch-details');
            
            item.addEventListener('click', (e) => {
                // Don't trigger if clicking on links or buttons
                if (e.target.tagName === 'A' || e.target.tagName === 'BUTTON' || 
                    e.target.closest('a') || e.target.closest('button')) {
                    return;
                }
                
                const isVisible = details.style.display !== 'none';
                
                // Toggle visibility
                details.style.display = isVisible ? 'none' : 'block';
                item.classList.toggle('active', !isVisible);
                
                // Rotate toggle icon
                if (toggleBtn) {
                    const icon = toggleBtn.querySelector('i');
                    if (icon) {
                        icon.className = isVisible ? 'fas fa-chevron-right' : 'fas fa-chevron-down';
                    }
                }
                
                // Scroll to show details
                if (!isVisible) {
                    setTimeout(() => {
                        item.scrollIntoView({ 
                            behavior: 'smooth', 
                            block: 'nearest' 
                        });
                    }, 100);
                }
            });
        });
    }

    getUniqueAuthors(commits) {
        const authors = new Set(commits.map(commit => commit.author));
        return authors.size;
    }

    calculateAvgCommitsPerDay(timelineData) {
        const totalCommits = timelineData.branches.reduce((sum, branch) => sum + branch.total_commits, 0);
        return totalCommits / timelineData.days_analyzed;
    }

    isValidGitHubUrl(url) {
        return url.includes('github.com/') && url.split('github.com/')[1].split('/').length >= 2;
    }

    extractRepoName(url) {
        try {
            const urlObj = new URL(url);
            return urlObj.pathname.substring(1);
        } catch {
            const match = url.match(/github\.com\/([^\/]+\/[^\/]+)/);
            return match ? match[1] : url;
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

    hexToRGBA(hex, alpha) {
        const r = parseInt(hex.slice(1, 3), 16);
        const g = parseInt(hex.slice(3, 5), 16);
        const b = parseInt(hex.slice(5, 7), 16);
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }

    formatDate(dateString) {
        if (!dateString) return 'N/A';
        return luxon.DateTime.fromISO(dateString).toFormat('MMM dd, yyyy');
    }

    formatChartDate(dateString) {
        return luxon.DateTime.fromISO(dateString).toFormat('MMM dd');
    }

    formatDateTime(dateString) {
        const dt = luxon.DateTime.fromISO(dateString);
        const now = luxon.DateTime.now();
        const diff = now.diff(dt, 'days').days;
        
        if (diff < 1) {
            return dt.toFormat('HH:mm');
        } else if (diff < 7) {
            return dt.toRelative();
        } else {
            return dt.toFormat('MMM dd');
        }
    }

    formatDateRange(timelineData) {
        if (timelineData.branches.length > 0) {
            const allCommits = timelineData.branches.flatMap(b => b.commits);
            if (allCommits.length > 0) {
                const dates = allCommits.map(c => new Date(c.date)).sort((a, b) => a - b);
                const firstDate = dates[0];
                const lastDate = dates[dates.length - 1];
                return `${firstDate.getFullYear()}-${(firstDate.getMonth() + 1).toString().padStart(2, '0')}-${firstDate.getDate().toString().padStart(2, '0')} to ${lastDate.getFullYear()}-${(lastDate.getMonth() + 1).toString().padStart(2, '0')}-${lastDate.getDate().toString().padStart(2, '0')}`;
            }
        }
        return 'No commits';
    }

    truncateText(text, maxLength) {
        if (!text) return '';
        if (text.length <= maxLength) return text;
        return text.substring(0, maxLength).trim() + '...';
    }

    exportRepositoryData(repoUrl, data) {
        const repoName = this.extractRepoName(repoUrl).replace(/\//g, '_');
        const jsonStr = JSON.stringify(data, null, 2);
        const blob = new Blob([jsonStr], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        
        const a = document.createElement('a');
        a.href = url;
        a.download = `${repoName}_commits_${new Date().toISOString().split('T')[0]}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    removeRepository(repoId) {
        const repoElement = document.getElementById(repoId);
        if (!repoElement) return;
        
        // Add removal animation
        repoElement.style.transform = 'translateX(-100%)';
        repoElement.style.opacity = '0';
        repoElement.style.transition = 'all 0.5s ease';
        
        setTimeout(() => {
            repoElement.remove();
            
            // Remove from repositories array
            const repoIndex = this.repositories.findIndex(r => r.id === repoId);
            if (repoIndex > -1) {
                this.repositories.splice(repoIndex, 1);
            }
            
            // Destroy chart
            if (this.charts.has(repoId)) {
                this.charts.get(repoId).destroy();
                this.charts.delete(repoId);
            }
            
            // Renumber remaining repositories
            this.renumberRepositories();
            
            // Update stats
            this.updateDashboardStats();
        }, 500);
    }

    renumberRepositories() {
        const repoElements = document.querySelectorAll('.repo-component');
        
        repoElements.forEach((element, index) => {
            const repoId = element.id;
            const repo = this.repositories.find(r => r.id === repoId);
            
            if (repo) {
                repo.index = index + 1;
                element.dataset.index = index + 1;
                
                const indexElement = element.querySelector('.repo-index');
                if (indexElement) {
                    indexElement.textContent = index + 1;
                }
            }
        });
    }

    updateDashboardStats() {
        const totalRepos = this.repositories.length;
        const totalBranches = this.repositories.reduce((sum, repo) => sum + repo.branchCount, 0);
        const totalCommits = this.repositories.reduce((sum, repo) => sum + repo.totalCommits, 0);
        
        // You can display these stats somewhere in the UI
        console.log(`Dashboard Stats: ${totalRepos} repos, ${totalBranches} branches, ${totalCommits} commits`);
    }

    sortRepositories(sortType) {
        switch(sortType) {
            case 'newest':
                this.repositories.sort((a, b) => b.addedTime - a.addedTime);
                break;
            case 'oldest':
                this.repositories.sort((a, b) => a.addedTime - b.addedTime);
                break;
            case 'commits_desc':
                this.repositories.sort((a, b) => b.totalCommits - a.totalCommits);
                break;
            case 'commits_asc':
                this.repositories.sort((a, b) => a.totalCommits - b.totalCommits);
                break;
            case 'branches_desc':
                this.repositories.sort((a, b) => b.branchCount - a.branchCount);
                break;
            case 'branches_asc':
                this.repositories.sort((a, b) => a.branchCount - b.branchCount);
                break;
        }
        
        // Re-render dashboard in sorted order
        this.renderSortedDashboard();
    }

    renderSortedDashboard() {
        const dashboard = document.getElementById('dashboard');
        dashboard.innerHTML = '';
        
        this.repositories.forEach(repo => {
            const repoElement = document.getElementById(repo.id);
            if (repoElement) {
                dashboard.appendChild(repoElement.cloneNode(true));
                // Reattach event listeners
                this.setupRepoElementEvents(repo.id);
            }
        });
    }

    setupRepoElementEvents(repoId) {
        // Reattach event listeners for a repository element
        // This would be similar to the event listeners in createRepoComponent
    }

    clearAll() {
        if (this.repositories.length === 0) return;
        
        if (!confirm('Are you sure you want to clear all repositories from the dashboard?')) {
            return;
        }
        
        const dashboard = document.getElementById('dashboard');
        dashboard.innerHTML = '';
        
        // Destroy all charts
        this.charts.forEach(chart => chart.destroy());
        this.charts.clear();
        
        // Clear repositories array
        this.repositories = [];
        this.repoIndex = 1;
        
        // Update stats
        this.updateDashboardStats();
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
            <div class="error-alert">
                <div class="error-icon">
                    <i class="fas fa-exclamation-circle"></i>
                </div>
                <div class="error-content">
                    <strong>Error:</strong>
                    <p>${message}</p>
                </div>
                <button class="error-close" onclick="this.parentElement.style.display='none'">
                    <i class="fas fa-times"></i>
                </button>
            </div>
        `;
        errorContainer.style.display = 'block';
        
        setTimeout(() => {
            errorContainer.style.display = 'none';
        }, 10000);
    }
}

// Initialize the dashboard when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    window.dashboard = new GitHubDashboard();
});