// Global Variables
let currentUser = null;
let todayLog = null;
let currentLogId = null;
let employeesList = [];
let employeeToDelete = null;

// Pagination Variables
let currentEmployeePage = 1;
let currentTimeLogPage = 1;
let employeesPerPage = 10;
let timeLogsPerPage = 10;
let totalEmployeePages = 1;
let totalTimeLogPages = 1;
let filteredTimeLogs = [];
let filteredEmployees = [];

// Initialize Application
document.addEventListener('DOMContentLoaded', function() {
    initializeApp();
});

function initializeApp() {
    // Setup login form
    document.getElementById('loginForm').addEventListener('submit', handleLogin);
    
    // Start real-time clock
    updateRealTimeClock();
    setInterval(updateRealTimeClock, 1000);
    
    // Set current date
    updateCurrentDate();
    
    // Listen for auth state changes
    timeTrackerService.onAuthStateChanged(async (user) => {
        if (user) {
            try {
                const employee = await timeTrackerService.getCurrentEmployee();
                if (employee) {
                    currentUser = {
                        uid: user.uid,
                        email: user.email,
                        ...employee
                    };
                    showAppPage();
                    initializeTimeTracking();
                } else {
                    await timeTrackerService.logoutUser();
                    showMessage('Error', 'Employee record not found. Please contact HR.');
                }
            } catch (error) {
                console.error('Auth error:', error);
                showMessage('Error', 'Failed to load employee data.');
            }
        } else {
            currentUser = null;
            showLoginPage();
        }
    });
}

// Authentication
async function handleLogin(e) {
    e.preventDefault();
    
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const originalText = submitBtn.innerHTML;
    
    submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin me-2"></i>Signing in...';
    submitBtn.disabled = true;
    
    try {
        await timeTrackerService.loginUser(email, password);
    } catch (error) {
        let errorMessage = 'Login failed. Please check your credentials.';
        if (error.code === 'auth/invalid-credential') {
            errorMessage = 'Invalid email or password.';
        } else if (error.code === 'auth/user-not-found') {
            errorMessage = 'No account found with this email.';
        } else if (error.code === 'auth/wrong-password') {
            errorMessage = 'Incorrect password.';
        }
        
        showMessage('Login Failed', errorMessage);
        submitBtn.innerHTML = originalText;
        submitBtn.disabled = false;
    }
}

function showLoginPage() {
    document.getElementById('loginPage').style.display = 'block';
    document.getElementById('appPage').style.display = 'none';
    document.getElementById('loginForm').reset();
}

function showAppPage() {
    document.getElementById('loginPage').style.display = 'none';
    document.getElementById('appPage').style.display = 'block';
    document.getElementById('userWelcome').textContent = `Welcome, ${currentUser.name}`;
    
    // Show appropriate view based on role
    const isAdmin = currentUser.role === 'HR'; // ONLY HR is admin
    document.getElementById('employeeView').style.display = !isAdmin ? 'block' : 'none';
    document.getElementById('adminView').style.display = isAdmin ? 'block' : 'none';
    
    // Update welcome message
    const welcomeTitle = document.getElementById('welcomeTitle');
    const welcomeSubtitle = document.getElementById('welcomeSubtitle');
    
    if (isAdmin) {
        welcomeTitle.textContent = 'Time Tracking Admin Dashboard';
        welcomeSubtitle.textContent = 'Manage employees and monitor time tracking';
        initializeAdminView();
    } else {
        welcomeTitle.textContent = `Time Tracking - ${currentUser.name}`;
        welcomeSubtitle.textContent = 'Clock in/out and track your working hours';
    }
}

// Real-time Clock
function updateRealTimeClock() {
    const now = new Date();
    const timeString = now.toLocaleTimeString('en-US', { hour12: false });
    const timeElement = document.getElementById('currentTime');
    const liveClock = document.getElementById('liveClock');
    
    if (timeElement) timeElement.textContent = timeString;
    if (liveClock) liveClock.textContent = timeString;
}

function updateCurrentDate() {
    const now = new Date();
    const dateString = now.toLocaleDateString('en-US', { 
        weekday: 'long', 
        year: 'numeric', 
        month: 'long', 
        day: 'numeric' 
    });
    const dateElement = document.getElementById('currentDate');
    if (dateElement) dateElement.textContent = dateString;
}

// Time Tracking Functions
async function initializeTimeTracking() {
    try {
        // Check auto clock-out (24 hours)
        const autoCheck = await timeTrackerService.checkAutoClockOut(currentUser.employeeId);
        if (autoCheck.autoClockOut) {
            showMessage('Auto Clock-Out', 
                `You have been automatically clocked out after ${autoCheck.duration.toFixed(2)} hours. ` +
                'Please clock in again for your next shift.'
            );
        }
        
        // Check if didn't clock out yesterday
        const missedClockOut = await timeTrackerService.checkYesterdayClockOut(currentUser.employeeId);
        if (missedClockOut) {
            document.getElementById('yesterdayWarning').classList.remove('d-none');
        }
        
        // Load today's time log
        await loadTodayTimeLog();
        
        // Load recent logs
        await loadRecentTimeLogs();
        
        // Load stats
        await loadEmployeeStats();
        
    } catch (error) {
        console.error('Error initializing time tracking:', error);
        showMessage('Error', 'Failed to load time tracking data');
    }
}

async function loadTodayTimeLog() {
    try {
        todayLog = await timeTrackerService.getTodayTimeLog(currentUser.employeeId);
        
        const clockInBtn = document.getElementById('clockInBtn');
        const clockOutBtn = document.getElementById('clockOutBtn');
        const currentStatus = document.getElementById('currentStatus');
        const statusMessage = document.getElementById('statusMessage');
        
        if (todayLog && todayLog.status === 'Clocked In') {
            // Currently clocked in
            currentLogId = todayLog.id;
            
            clockInBtn.disabled = true;
            clockOutBtn.disabled = false;
            
            currentStatus.textContent = 'Clocked In';
            currentStatus.className = 'status-badge status-in mb-3';
            statusMessage.textContent = `Clocked in at ${formatTime(todayLog.clockIn)}`;
            
            // Calculate current duration
            const clockInTime = todayLog.clockIn.toDate();
            const now = new Date();
            const durationHours = (now - clockInTime) / (1000 * 60 * 60);
            updateDurationDisplay(durationHours);
            
        } else {
            // Currently clocked out
            currentLogId = null;
            
            clockInBtn.disabled = false;
            clockOutBtn.disabled = true;
            
            currentStatus.textContent = 'Clocked Out';
            currentStatus.className = 'status-badge status-out mb-3';
            statusMessage.textContent = 'Ready to clock in';
            
            if (todayLog && todayLog.duration) {
                updateDurationDisplay(todayLog.duration);
                statusMessage.textContent = `Last clock out: ${formatTime(todayLog.clockOut)}`;
            } else {
                updateDurationDisplay(0);
            }
        }
        
    } catch (error) {
        console.error('Error loading today log:', error);
    }
}

async function clockIn() {
    try {
        // Perform clock in
        const result = await timeTrackerService.clockIn(currentUser);
        
        // Show success message
        document.getElementById('clockMessage').innerHTML = `
            <div class="alert alert-success">
                <i class="fas fa-check-circle me-2"></i>
                Clocked in successfully at ${new Date().toLocaleTimeString()}<br>
                Location: ${result.location || 'Office'}
            </div>
        `;
        
        // Reload data
        await loadTodayTimeLog();
        await loadRecentTimeLogs();
        
    } catch (error) {
        console.error('Clock in error:', error);
        showMessage('Error', `Failed to clock in: ${error.message}`);
    }
}

function showClockOutConfirmation() {
    if (!todayLog || !currentLogId) return;
    
    const clockInTime = todayLog.clockIn.toDate();
    const now = new Date();
    const durationHours = (now - clockInTime) / (1000 * 60 * 60);
    
    const modal = new bootstrap.Modal(document.getElementById('clockOutModal'));
    
    if (durationHours < 9) {
        // Show undertime warning
        document.getElementById('undertimeWarning').classList.remove('d-none');
        document.getElementById('normalClockOut').classList.add('d-none');
        document.getElementById('undertimeHours').textContent = durationHours.toFixed(2);
    } else {
        // Show normal clock out
        document.getElementById('undertimeWarning').classList.add('d-none');
        document.getElementById('normalClockOut').classList.remove('d-none');
        document.getElementById('workedHours').textContent = durationHours.toFixed(2);
    }
    
    // Clear notes
    document.getElementById('clockOutNotes').value = '';
    
    modal.show();
}

async function confirmClockOut() {
    try {
        const notes = document.getElementById('clockOutNotes').value;
        
        const result = await timeTrackerService.clockOut(currentLogId, currentUser.id);
        
        // Close modal
        const modal = bootstrap.Modal.getInstance(document.getElementById('clockOutModal'));
        if (modal) modal.hide();
        
        // Show appropriate message
        let message = 'Successfully clocked out!';
        if (result.undertime) {
            message = `Clocked out after ${result.duration.toFixed(2)} hours (Undertime). ` +
                     'Please inform your supervisor if this was unexpected.';
        } else if (result.overtime) {
            message = `Clocked out after ${result.duration.toFixed(2)} hours (Overtime). ` +
                     'Thank you for your hard work!';
        }
        
        document.getElementById('clockMessage').innerHTML = `
            <div class="alert alert-info">
                <i class="fas fa-check-circle me-2"></i>
                ${message}<br>
                Total hours: ${result.duration.toFixed(2)}
            </div>
        `;
        
        // Clear location info
        document.getElementById('locationInfo').textContent = '';
        
        // Reload data
        await loadTodayTimeLog();
        await loadRecentTimeLogs();
        await loadEmployeeStats();
        
    } catch (error) {
        console.error('Clock out error:', error);
        showMessage('Error', `Failed to clock out: ${error.message}`);
    }
}

async function loadRecentTimeLogs() {
    const container = document.getElementById('recentLogsContainer');
    
    try {
        const logs = await timeTrackerService.getEmployeeTimeLogs(currentUser.employeeId, 10);
        
        if (logs.length === 0) {
            container.innerHTML = `
                <div class="text-center py-4">
                    <i class="fas fa-history fa-3x text-muted mb-3"></i>
                    <h5 class="text-muted">No Time Logs Found</h5>
                    <p class="text-muted">Your time logs will appear here after clocking in/out.</p>
                </div>
            `;
            return;
        }
        
        let html = `
            <div class="table-responsive">
                <table class="table table-hover">
                    <thead>
                        <tr>
                            <th>Date</th>
                            <th>Clock In</th>
                            <th>Clock Out</th>
                            <th>Duration</th>
                            <th>Status</th>
                        </tr>
                    </thead>
                    <tbody>
        `;
        
        logs.forEach(log => {
            const clockInTime = formatTime(log.clockIn);
            const clockOutTime = log.clockOut ? formatTime(log.clockOut) : '--';
            const duration = log.duration ? `${log.duration.toFixed(2)} hours` : '--';
            const statusClass = log.status === 'Clocked In' ? 'status-in' : 'status-out';
            
            let badges = '';
            if (log.undertime) badges += '<span class="badge bg-warning ms-1">Undertime</span>';
            if (log.overtime) badges += '<span class="badge bg-purple ms-1 text-white">Overtime</span>';
            if (log.autoClockOut) badges += '<span class="badge bg-secondary ms-1">Auto</span>';
            
            html += `
                <tr>
                    <td>${formatDate(log.date)}</td>
                    <td>${clockInTime}</td>
                    <td>${clockOutTime}</td>
                    <td>${duration}</td>
                    <td>
                        <span class="status-badge ${statusClass}">${log.status}</span>
                        ${badges}
                    </td>
                </tr>
            `;
        });
        
        html += `
                    </tbody>
                </table>
            </div>
            <p class="text-muted mt-3"><small>Showing ${logs.length} most recent logs</small></p>
        `;
        
        container.innerHTML = html;
        
    } catch (error) {
        container.innerHTML = `
            <div class="alert alert-danger">
                <h5>Error Loading Time Logs</h5>
                <p>${error.message}</p>
                <button class="btn btn-primary btn-sm" onclick="loadRecentTimeLogs()">Try Again</button>
            </div>
        `;
    }
}

async function loadEmployeeStats() {
    try {
        const logs = await timeTrackerService.getEmployeeTimeLogs(currentUser.employeeId, 30);
        
        // Calculate weekly hours (last 7 days)
        const oneWeekAgo = new Date();
        oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
        
        const weeklyHours = logs
            .filter(log => new Date(log.date) >= oneWeekAgo && log.duration)
            .reduce((total, log) => total + log.duration, 0);
        
        // Calculate monthly hours (last 30 days)
        const monthlyHours = logs
            .filter(log => log.duration)
            .reduce((total, log) => total + log.duration, 0);
        
        document.getElementById('weeklyHours').textContent = weeklyHours.toFixed(1);
        document.getElementById('monthlyHours').textContent = monthlyHours.toFixed(1);
        
    } catch (error) {
        console.error('Error loading stats:', error);
    }
}

function updateDurationDisplay(hours) {
    const durationFill = document.getElementById('durationFill');
    const durationText = document.getElementById('durationText');
    
    if (!durationFill || !durationText) return;
    
    // Calculate percentage (9 hours = 100%)
    const percentage = Math.min((hours / 9) * 100, 100);
    
    durationFill.style.width = `${percentage}%`;
    durationText.textContent = `${hours.toFixed(2)} hours`;
    
    // Change color based on hours
    if (hours < 9) {
        durationFill.style.background = 'linear-gradient(90deg, #ffc107, #ff9800)';
    } else if (hours > 9) {
        durationFill.style.background = 'linear-gradient(90deg, #9c27b0, #7b1fa2)';
    } else {
        durationFill.style.background = 'linear-gradient(90deg, #28a745, #218838)';
    }
}

// Admin View Functions
function initializeAdminView() {
    loadActiveEmployees();
    loadAllEmployees(1);
    loadAllTimeLogs(1);
}

async function loadActiveEmployees() {
    const container = document.getElementById('activeEmployeesContainer');
    
    try {
        const activeEmployees = await timeTrackerService.getActiveEmployees();
        
        if (activeEmployees.length === 0) {
            container.innerHTML = `
                <div class="text-center py-4">
                    <i class="fas fa-users fa-3x text-muted mb-3"></i>
                    <h5 class="text-muted">No Active Employees</h5>
                    <p class="text-muted">No employees are currently clocked in.</p>
                </div>
            `;
            return;
        }
        
        let html = '<div class="row">';
        
        activeEmployees.forEach(employee => {
            const clockInTime = employee.clockIn.toDate();
            const now = new Date();
            const durationHours = (now - clockInTime) / (1000 * 60 * 60);
            
            html += `
                <div class="col-md-6 col-lg-4 mb-3">
                    <div class="employee-card active">
                        <div class="d-flex justify-content-between align-items-start mb-2">
                            <div>
                                <h6 class="mb-1">${employee.employeeName}</h6>
                                <p class="mb-1 small text-muted">${employee.employeeId} - ${employee.department}</p>
                                <p class="mb-1 small">${employee.position}</p>
                            </div>
                            <span class="status-badge status-in">Active</span>
                        </div>
                        <div>
                            <p class="mb-1 small"><i class="fas fa-sign-in-alt me-1"></i> ${clockInTime.toLocaleTimeString()}</p>
                            <p class="mb-1 small"><i class="fas fa-clock me-1"></i> ${durationHours.toFixed(2)} hours</p>
                            <p class="mb-0 small text-muted"><i class="fas fa-map-marker-alt me-1"></i> ${employee.location || 'N/A'}</p>
                        </div>
                    </div>
                </div>
            `;
        });
        
        html += '</div>';
        
        container.innerHTML = html;
        
    } catch (error) {
        container.innerHTML = `
            <div class="alert alert-danger">
                <h5>Error Loading Active Employees</h5>
                <p>${error.message}</p>
                <button class="btn btn-primary btn-sm" onclick="loadActiveEmployees()">Try Again</button>
            </div>
        `;
    }
}

async function loadAllEmployees(page = 1) {
    const container = document.getElementById('employeesListContainer');
    
    try {
        employeesList = await timeTrackerService.getAllEmployees();
        
        if (employeesList.length === 0) {
            container.innerHTML = `
                <div class="text-center py-4">
                    <i class="fas fa-users fa-3x text-muted mb-3"></i>
                    <h5 class="text-muted">No Employees Found</h5>
                    <p class="text-muted">Add employees using the "Add Employee" button.</p>
                </div>
            `;
            return;
        }
        
        // Filter employees (if search filter exists)
        const searchFilter = document.getElementById('employeeSearchFilter')?.value.toLowerCase() || '';
        filteredEmployees = employeesList;
        
        if (searchFilter) {
            filteredEmployees = employeesList.filter(employee => 
                employee.name.toLowerCase().includes(searchFilter) ||
                employee.employeeId.toLowerCase().includes(searchFilter) ||
                employee.department.toLowerCase().includes(searchFilter) ||
                employee.position.toLowerCase().includes(searchFilter)
            );
        }
        
        // Sort employees by name (A-Z)
        filteredEmployees.sort((a, b) => a.name.localeCompare(b.name));
        
        // Calculate pagination
        totalEmployeePages = Math.ceil(filteredEmployees.length / employeesPerPage);
        currentEmployeePage = Math.min(page, totalEmployeePages);
        if (currentEmployeePage < 1) currentEmployeePage = 1;
        
        // Get employees for current page
        const startIndex = (currentEmployeePage - 1) * employeesPerPage;
        const endIndex = startIndex + employeesPerPage;
        const employeesToShow = filteredEmployees.slice(startIndex, endIndex);
        
        let html = `
            <div class="row mb-3">
                <div class="col-md-6">
                    <div class="input-group">
                        <span class="input-group-text"><i class="fas fa-search"></i></span>
                        <input type="text" class="form-control" id="employeeSearchFilter" 
                               placeholder="Search employees by name, ID, department..." 
                               onkeyup="filterEmployees()">
                    </div>
                </div>
                <div class="col-md-6 text-end">
                    <small class="text-muted">
                        Showing ${startIndex + 1}-${Math.min(endIndex, filteredEmployees.length)} 
                        of ${filteredEmployees.length} employees
                    </small>
                </div>
            </div>
            
            <div class="table-responsive">
                <table class="table table-hover">
                    <thead>
                        <tr>
                            <th>Employee ID</th>
                            <th>Name</th>
                            <th>Department</th>
                            <th>Position</th>
                            <th>Role</th>
                            <th>Status</th>
                            <th>Actions</th>
                        </tr>
                    </thead>
                    <tbody>
        `;
        
        employeesToShow.forEach(employee => {
            const roleClass = employee.role === 'HR' ? 'badge-role-hr' : 
                            employee.role === 'Head' ? 'badge-role-head' : 'badge-role-employee';
            
            html += `
                <tr>
                    <td><strong>${employee.employeeId}</strong></td>
                    <td>${employee.name}</td>
                    <td>${employee.department}</td>
                    <td>${employee.position}</td>
                    <td><span class="badge ${roleClass}">${employee.role}</span></td>
                    <td><span class="badge ${employee.currentStatus === 'Clocked In' ? 'bg-success' : 'bg-secondary'}">${employee.currentStatus || 'Not Started'}</span></td>
                    <td>
                        <button class="btn btn-sm btn-outline-danger" onclick="showDeleteEmployeeModal('${employee.employeeId}', '${employee.name}')">
                            <i class="fas fa-trash"></i> Delete
                        </button>
                    </td>
                </tr>
            `;
        });
        
        html += `
                    </tbody>
                </table>
            </div>
        `;
        
        // Add pagination controls
        if (totalEmployeePages > 1) {
            html += createPaginationControls(currentEmployeePage, totalEmployeePages, 'employee');
        }
        
        html += `
            <p class="text-muted mt-3">
                <small>Total employees: ${filteredEmployees.length} | Page ${currentEmployeePage} of ${totalEmployeePages}</small>
            </p>
        `;
        
        container.innerHTML = html;
        
    } catch (error) {
        container.innerHTML = `
            <div class="alert alert-danger">
                <h5>Error Loading Employees</h5>
                <p>${error.message}</p>
                <button class="btn btn-primary btn-sm" onclick="loadAllEmployees()">Try Again</button>
            </div>
        `;
    }
}

// Function to filter employees
function filterEmployees() {
    loadAllEmployees(1);
}

function showAddEmployeeModal() {
    const modal = new bootstrap.Modal(document.getElementById('addEmployeeModal'));
    
    // Clear form
    document.getElementById('addEmployeeForm').reset();
    document.getElementById('addEmployeeError').classList.add('d-none');
    document.getElementById('addEmployeeError').textContent = '';
    
    modal.show();
}

async function addNewEmployee() {
    const employeeId = document.getElementById('newEmployeeId').value.trim();
    const name = document.getElementById('newEmployeeName').value.trim();
    const email = document.getElementById('newEmployeeEmail').value.trim();
    const department = document.getElementById('newEmployeeDepartment').value;
    const position = document.getElementById('newEmployeePosition').value.trim();
    const role = document.getElementById('newEmployeeRole').value;
    const password = document.getElementById('newEmployeePassword').value;
    const confirmPassword = document.getElementById('newEmployeeConfirmPassword').value;
    
    const errorElement = document.getElementById('addEmployeeError');
    
    // Validation
    if (!employeeId || !name || !email || !department || !position || !role || !password) {
        errorElement.textContent = 'All fields are required.';
        errorElement.classList.remove('d-none');
        return;
    }
    
    if (password !== confirmPassword) {
        errorElement.textContent = 'Passwords do not match.';
        errorElement.classList.remove('d-none');
        return;
    }
    
    if (password.length < 6) {
        errorElement.textContent = 'Password must be at least 6 characters.';
        errorElement.classList.remove('d-none');
        return;
    }
    
    try {
        const employeeData = {
            employeeId,
            name,
            email,
            department,
            position,
            role
        };
        
        const result = await timeTrackerService.addEmployee(employeeData, password);
        
        // Close modal
        const modal = bootstrap.Modal.getInstance(document.getElementById('addEmployeeModal'));
        if (modal) modal.hide();
        
        // Show success message
        showMessage('Success', result.message);
        
        // Reload employees list
        await loadAllEmployees(1);
        
    } catch (error) {
        errorElement.textContent = error.message;
        errorElement.classList.remove('d-none');
    }
}

function showDeleteEmployeeModal(employeeId, employeeName) {
    employeeToDelete = employeeId;
    
    document.getElementById('deleteEmployeeId').textContent = employeeId;
    document.getElementById('deleteEmployeeName').textContent = employeeName;
    document.getElementById('deleteReason').value = '';
    
    const modal = new bootstrap.Modal(document.getElementById('deleteEmployeeModal'));
    modal.show();
}

async function confirmDeleteEmployee() {
    if (!employeeToDelete) return;
    
    try {
        const result = await timeTrackerService.deleteEmployee(employeeToDelete);
        
        // Close modal
        const modal = bootstrap.Modal.getInstance(document.getElementById('deleteEmployeeModal'));
        if (modal) modal.hide();
        
        // Show success message
        showMessage('Success', result.message);
        
        // Reload employees list
        await loadAllEmployees(currentEmployeePage);
        
        // Clear variable
        employeeToDelete = null;
        
    } catch (error) {
        showMessage('Error', error.message);
    }
}

async function loadAllTimeLogs(page = 1) {
    const tbody = document.getElementById('allTimeLogsTable');
    const countElement = document.getElementById('timeLogsCount');
    
    try {
        const startDate = document.getElementById('startDateFilter').value;
        const endDate = document.getElementById('endDateFilter').value;
        
        let logs = await timeTrackerService.getAllTimeLogs(startDate || null, endDate || null);
        
        // Apply additional filters
        const employeeFilter = document.getElementById('employeeFilter').value.toLowerCase();
        const statusFilter = document.getElementById('statusFilter').value;
        
        if (employeeFilter) {
            logs = logs.filter(log => 
                log.employeeName.toLowerCase().includes(employeeFilter) ||
                log.employeeId.toLowerCase().includes(employeeFilter)
            );
        }
        
        if (statusFilter) {
            logs = logs.filter(log => log.status === statusFilter);
        }
        
        // Store filtered logs globally for pagination
        filteredTimeLogs = logs;
        
        if (filteredTimeLogs.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="7" class="text-center py-4 text-muted">
                        No time logs found
                    </td>
                </tr>
            `;
            
            // Add pagination container (empty)
            const paginationContainer = document.getElementById('timeLogsPagination');
            if (paginationContainer) {
                paginationContainer.innerHTML = '';
            }
            
            countElement.textContent = 'No time logs found';
            return;
        }
        
        // Sort by date (newest first)
        filteredTimeLogs.sort((a, b) => new Date(b.date) - new Date(a.date));
        
        // Calculate pagination
        totalTimeLogPages = Math.ceil(filteredTimeLogs.length / timeLogsPerPage);
        currentTimeLogPage = Math.min(page, totalTimeLogPages);
        if (currentTimeLogPage < 1) currentTimeLogPage = 1;
        
        // Get logs for current page
        const startIndex = (currentTimeLogPage - 1) * timeLogsPerPage;
        const endIndex = startIndex + timeLogsPerPage;
        const logsToShow = filteredTimeLogs.slice(startIndex, endIndex);
        
        let html = '';
        
        logsToShow.forEach(log => {
            const clockInTime = formatTime(log.clockIn);
            const clockOutTime = log.clockOut ? formatTime(log.clockOut) : '--';
            const duration = log.duration ? `${log.duration.toFixed(2)} hours` : '--';
            const statusClass = log.status === 'Clocked In' ? 'status-in' : 'status-out';
            
            let badges = '';
            if (log.undertime) badges += '<span class="badge bg-warning ms-1">Undertime</span>';
            if (log.overtime) badges += '<span class="badge bg-purple ms-1 text-white">Overtime</span>';
            if (log.autoClockOut) badges += '<span class="badge bg-secondary ms-1">Auto</span>';
            
            html += `
                <tr>
                    <td>
                        <div class="fw-semibold">${log.employeeName}</div>
                        <small class="text-muted">${log.employeeId}</small>
                    </td>
                    <td>${formatDate(log.date)}</td>
                    <td>${clockInTime}</td>
                    <td>${clockOutTime}</td>
                    <td>${duration}</td>
                    <td>
                        <span class="status-badge ${statusClass}">${log.status}</span>
                        ${badges}
                    </td>
                    <td>
                        <small>${log.location || 'N/A'}</small>
                    </td>
                </tr>
            `;
        });
        
        tbody.innerHTML = html;
        
        // Create or update pagination container
        let paginationContainer = document.getElementById('timeLogsPagination');
        if (!paginationContainer) {
            paginationContainer = document.createElement('div');
            paginationContainer.id = 'timeLogsPagination';
            tbody.parentNode.parentNode.after(paginationContainer);
        }
        
        if (totalTimeLogPages > 1) {
            paginationContainer.innerHTML = createPaginationControls(currentTimeLogPage, totalTimeLogPages, 'timeLog');
        } else {
            paginationContainer.innerHTML = '';
        }
        
        countElement.textContent = `Showing ${startIndex + 1}-${Math.min(endIndex, filteredTimeLogs.length)} of ${filteredTimeLogs.length} time log(s)`;
        
    } catch (error) {
        tbody.innerHTML = `
            <tr>
                <td colspan="7" class="text-center py-4 text-danger">
                    Error loading time logs: ${error.message}
                </td>
            </tr>
        `;
        countElement.textContent = 'Error loading';
    }
}

// Function to create pagination controls
function createPaginationControls(currentPage, totalPages, type) {
    let html = `
        <nav aria-label="Page navigation" class="mt-3">
            <ul class="pagination justify-content-center">
    `;
    
    // Previous button
    html += `
        <li class="page-item ${currentPage === 1 ? 'disabled' : ''}">
            <a class="page-link" href="#" onclick="goToPage('${type}', ${currentPage - 1})" aria-label="Previous">
                <span aria-hidden="true">&laquo;</span>
            </a>
        </li>
    `;
    
    // Page numbers
    const maxVisiblePages = 5;
    let startPage = Math.max(1, currentPage - Math.floor(maxVisiblePages / 2));
    let endPage = Math.min(totalPages, startPage + maxVisiblePages - 1);
    
    // Adjust start page if we're near the end
    if (endPage - startPage + 1 < maxVisiblePages) {
        startPage = Math.max(1, endPage - maxVisiblePages + 1);
    }
    
    // First page
    if (startPage > 1) {
        html += `
            <li class="page-item">
                <a class="page-link" href="#" onclick="goToPage('${type}', 1)">1</a>
            </li>
        `;
        if (startPage > 2) {
            html += `<li class="page-item disabled"><span class="page-link">...</span></li>`;
        }
    }
    
    // Page numbers
    for (let i = startPage; i <= endPage; i++) {
        html += `
            <li class="page-item ${i === currentPage ? 'active' : ''}">
                <a class="page-link" href="#" onclick="goToPage('${type}', ${i})">${i}</a>
            </li>
        `;
    }
    
    // Last page
    if (endPage < totalPages) {
        if (endPage < totalPages - 1) {
            html += `<li class="page-item disabled"><span class="page-link">...</span></li>`;
        }
        html += `
            <li class="page-item">
                <a class="page-link" href="#" onclick="goToPage('${type}', ${totalPages})">${totalPages}</a>
            </li>
        `;
    }
    
    // Next button
    html += `
        <li class="page-item ${currentPage === totalPages ? 'disabled' : ''}">
            <a class="page-link" href="#" onclick="goToPage('${type}', ${currentPage + 1})" aria-label="Next">
                <span aria-hidden="true">&raquo;</span>
            </a>
        </li>
    `;
    
    html += `
            </ul>
        </nav>
        
        <div class="text-center mt-2">
            <div class="btn-group" role="group">
                <button type="button" class="btn btn-outline-secondary btn-sm ${employeesPerPage === 10 && type === 'employee' ? 'active' : (timeLogsPerPage === 10 && type === 'timeLog' ? 'active' : '')}" 
                        onclick="changeItemsPerPage('${type}', 10)">10 per page</button>
                <button type="button" class="btn btn-outline-secondary btn-sm ${employeesPerPage === 25 && type === 'employee' ? 'active' : (timeLogsPerPage === 25 && type === 'timeLog' ? 'active' : '')}" 
                        onclick="changeItemsPerPage('${type}', 25)">25 per page</button>
                <button type="button" class="btn btn-outline-secondary btn-sm ${employeesPerPage === 50 && type === 'employee' ? 'active' : (timeLogsPerPage === 50 && type === 'timeLog' ? 'active' : '')}" 
                        onclick="changeItemsPerPage('${type}', 50)">50 per page</button>
            </div>
        </div>
    `;
    
    return html;
}

// Function to navigate to specific page
function goToPage(type, page) {
    if (type === 'employee') {
        loadAllEmployees(page);
    } else if (type === 'timeLog') {
        loadAllTimeLogs(page);
    }
}

// Function to change items per page
function changeItemsPerPage(type, itemsPerPage) {
    if (type === 'employee') {
        employeesPerPage = itemsPerPage;
        loadAllEmployees(1); // Go back to page 1
    } else if (type === 'timeLog') {
        timeLogsPerPage = itemsPerPage;
        loadAllTimeLogs(1); // Go back to page 1
    }
}

function clearTimeLogFilters() {
    document.getElementById('startDateFilter').value = '';
    document.getElementById('endDateFilter').value = '';
    document.getElementById('employeeFilter').value = '';
    document.getElementById('statusFilter').value = '';
    
    // Also clear employee search filter if it exists
    const employeeSearchFilter = document.getElementById('employeeSearchFilter');
    if (employeeSearchFilter) {
        employeeSearchFilter.value = '';
    }
    
    loadAllTimeLogs(1);
    loadAllEmployees(1);
}

async function exportTimeLogs() {
    try {
        const startDate = document.getElementById('startDateFilter').value;
        const endDate = document.getElementById('endDateFilter').value;
        
        const data = await timeTrackerService.exportTimeLogsToExcel(startDate || null, endDate || null);
        
        if (data.length === 0) {
            showMessage('No Data', 'No time logs to export');
            return;
        }
        
        // Create worksheet
        const ws = XLSX.utils.json_to_sheet(data);
        
        // Create workbook
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Time Logs');
        
        // Generate filename
        const dateStr = new Date().toISOString().split('T')[0].replace(/-/g, '');
        const filename = `Luo_City_Spa_Time_Logs_${dateStr}.xlsx`;
        
        // Download
        XLSX.writeFile(wb, filename);
        
        showMessage('Success', `Excel report downloaded: ${filename}`);
        
    } catch (error) {
        console.error('Export error:', error);
        showMessage('Error', `Failed to export: ${error.message}`);
    }
}

// Utility Functions
function formatTime(timestamp) {
    if (!timestamp) return '--';
    try {
        if (timestamp.toDate) {
            return timestamp.toDate().toLocaleTimeString('en-US', { 
                hour12: false, 
                hour: '2-digit', 
                minute: '2-digit' 
            });
        }
        return '--';
    } catch (e) {
        return '--';
    }
}

function formatDate(dateString) {
    if (!dateString) return '--';
    try {
        const date = new Date(dateString);
        return date.toLocaleDateString('en-US', { 
            year: 'numeric', 
            month: 'short', 
            day: 'numeric' 
        });
    } catch (e) {
        return dateString;
    }
}

function showMessage(title, message) {
    document.getElementById('messageModalTitle').textContent = title;
    document.getElementById('messageModalBody').textContent = message;
    const modal = new bootstrap.Modal(document.getElementById('messageModal'));
    modal.show();
}

function logout() {
    if (confirm('Are you sure you want to logout?')) {
        timeTrackerService.logoutUser().catch(error => {
            console.error('Logout error:', error);
        });
    }
}

// Make functions globally available
window.clockIn = clockIn;
window.showClockOutConfirmation = showClockOutConfirmation;
window.confirmClockOut = confirmClockOut;
window.loadRecentTimeLogs = loadRecentTimeLogs;
window.loadActiveEmployees = loadActiveEmployees;
window.loadAllTimeLogs = loadAllTimeLogs;
window.clearTimeLogFilters = clearTimeLogFilters;
window.exportTimeLogs = exportTimeLogs;
window.logout = logout;
window.showAddEmployeeModal = showAddEmployeeModal;
window.addNewEmployee = addNewEmployee;
window.showDeleteEmployeeModal = showDeleteEmployeeModal;
window.confirmDeleteEmployee = confirmDeleteEmployee;
window.filterEmployees = filterEmployees;
window.goToPage = goToPage;
window.changeItemsPerPage = changeItemsPerPage;