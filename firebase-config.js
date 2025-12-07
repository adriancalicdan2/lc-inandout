// Firebase Configuration
const firebaseConfig = {
    apiKey: "AIzaSyAfaVfpgWBP0l1xnt0s91mR2C6mSWAam6U",
    authDomain: "luo-city-spa-club-836bf.firebaseapp.com",
    projectId: "luo-city-spa-club-836bf",
    storageBucket: "luo-city-spa-club-836bf.firebasestorage.app",
    messagingSenderId: "25443267460",
    appId: "1:25443267460:web:d345d5227187b6716da3d1",
    measurementId: "G-P857NTSPJ2"
};

// Initialize Firebase
const app = firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();

// Time Tracker Service
const timeTrackerService = {
    // Authentication Methods
    async loginUser(email, password) {
        try {
            const userCredential = await auth.signInWithEmailAndPassword(email, password);
            return userCredential.user;
        } catch (error) {
            console.error('Login error:', error);
            throw error;
        }
    },

    async logoutUser() {
        try {
            await auth.signOut();
        } catch (error) {
            console.error('Logout error:', error);
            throw error;
        }
    },

    onAuthStateChanged(callback) {
        return auth.onAuthStateChanged(callback);
    },

    // Get current employee
    async getCurrentEmployee() {
        try {
            const user = auth.currentUser;
            if (!user) return null;

            const employeeQuery = await db.collection('employees')
                .where('email', '==', user.email)
                .limit(1)
                .get();

            if (!employeeQuery.empty) {
                const doc = employeeQuery.docs[0];
                return {
                    id: doc.id,
                    ...doc.data()
                };
            }
            return null;
        } catch (error) {
            console.error('Error getting employee:', error);
            throw error;
        }
    },

    // Add new employee (HR only)
    async addEmployee(employeeData, password) {
        try {
            // Check if employee ID already exists
            const existingIdQuery = await db.collection('employees')
                .where('employeeId', '==', employeeData.employeeId)
                .get();
            
            if (!existingIdQuery.empty) {
                throw new Error('Employee ID already exists');
            }

            // Check if email already exists
            const existingEmailQuery = await db.collection('employees')
                .where('email', '==', employeeData.email)
                .get();
            
            if (!existingEmailQuery.empty) {
                throw new Error('Email already registered');
            }

            // 1. Create auth user
            const userCredential = await auth.createUserWithEmailAndPassword(
                employeeData.email, 
                password
            );
            
            // 2. Add to Firestore
            const employeeDoc = {
                employeeId: employeeData.employeeId,
                name: employeeData.name,
                email: employeeData.email,
                department: employeeData.department,
                role: employeeData.role,
                position: employeeData.position,
                uid: userCredential.user.uid,
                createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                currentStatus: 'Not Started',
                timeTrackerAccess: true,
                createdBy: auth.currentUser.uid,
                isActive: true
            };
            
            await db.collection('employees').doc(userCredential.user.uid).set(employeeDoc);
            
            return {
                success: true,
                employeeId: employeeData.employeeId,
                uid: userCredential.user.uid,
                message: `Employee ${employeeData.name} added successfully`
            };
            
        } catch (error) {
            console.error('Add employee error:', error);
            throw new Error(`Failed to add employee: ${error.message}`);
        }
    },

    // Get all employees (for admin)
    async getAllEmployees() {
        try {
            const querySnapshot = await db.collection('employees').get();
            const employees = [];
            
            querySnapshot.forEach((doc) => {
                employees.push({
                    id: doc.id,
                    ...doc.data()
                });
            });
            
            return employees;
        } catch (error) {
            console.error('Error getting employees:', error);
            throw error;
        }
    },

    // Delete employee (HR only)
    async deleteEmployee(employeeId) {
        try {
            // Find employee by employeeId
            const querySnapshot = await db.collection('employees')
                .where('employeeId', '==', employeeId)
                .limit(1)
                .get();
            
            if (querySnapshot.empty) {
                throw new Error('Employee not found');
            }
            
            const employeeDoc = querySnapshot.docs[0];
            const employeeData = employeeDoc.data();
            
            // Check if trying to delete self
            const currentUser = auth.currentUser;
            if (currentUser && currentUser.uid === employeeData.uid) {
                throw new Error('Cannot delete your own account');
            }
            
            // Mark as inactive instead of deleting (soft delete)
            await employeeDoc.ref.update({
                isActive: false,
                deletedAt: firebase.firestore.FieldValue.serverTimestamp(),
                deletedBy: currentUser.uid
            });
            
            return {
                success: true,
                message: `Employee ${employeeData.name} marked as inactive`
            };
            
        } catch (error) {
            console.error('Delete employee error:', error);
            throw new Error(`Failed to delete employee: ${error.message}`);
        }
    },

    // Clock In
    async clockIn(employeeData) {
        try {
            const today = new Date().toISOString().split('T')[0];
            
            // Check if already clocked in today
            const existingLog = await this.getTodayTimeLog(employeeData.employeeId);
            if (existingLog && existingLog.status === 'Clocked In') {
                throw new Error('Already clocked in today');
            }

            // Try to get location
            let location = 'Office';
            try {
                const response = await fetch('https://ipapi.co/json/');
                const data = await response.json();
                location = `${data.city}, ${data.region}`;
            } catch (e) {
                console.log('Location service failed, using default');
            }

            const clockInData = {
                employeeId: employeeData.employeeId,
                employeeName: employeeData.name,
                department: employeeData.department,
                position: employeeData.position,
                clockIn: firebase.firestore.FieldValue.serverTimestamp(),
                clockOut: null,
                status: 'Clocked In',
                date: today,
                location: location,
                duration: null,
                undertime: false,
                overtime: false,
                autoClockOut: false,
                notes: ''
            };

            const docRef = await db.collection('timeLogs').add(clockInData);
            
            // Update employee status
            await db.collection('employees').doc(employeeData.id).update({
                currentStatus: 'Clocked In',
                lastClockIn: firebase.firestore.FieldValue.serverTimestamp()
            });

            return {
                success: true,
                logId: docRef.id,
                timestamp: new Date().toISOString(),
                location: location
            };

        } catch (error) {
            console.error('Clock in error:', error);
            throw new Error(`Failed to clock in: ${error.message}`);
        }
    },

    // Clock Out
    async clockOut(logId, employeeId) {
        try {
            const logRef = db.collection('timeLogs').doc(logId);
            const logDoc = await logRef.get();
            
            if (!logDoc.exists) {
                throw new Error('Time log not found');
            }

            const logData = logDoc.data();
            const clockInTime = logData.clockIn.toDate();
            const clockOutTime = new Date();
            
            // Calculate duration in hours
            const durationMs = clockOutTime - clockInTime;
            const durationHours = durationMs / (1000 * 60 * 60);
            
            // Check for undertime (< 9 hours)
            const undertime = durationHours < 9;
            const overtime = durationHours > 9;

            await logRef.update({
                clockOut: firebase.firestore.FieldValue.serverTimestamp(),
                duration: parseFloat(durationHours.toFixed(2)),
                status: 'Clocked Out',
                undertime: undertime,
                overtime: overtime,
                autoClockOut: false
            });

            // Update employee status
            await db.collection('employees').doc(employeeId).update({
                currentStatus: 'Clocked Out',
                lastClockOut: firebase.firestore.FieldValue.serverTimestamp()
            });

            return {
                success: true,
                duration: durationHours,
                undertime: undertime,
                overtime: overtime,
                clockIn: clockInTime.toISOString(),
                clockOut: clockOutTime.toISOString()
            };

        } catch (error) {
            console.error('Clock out error:', error);
            throw new Error(`Failed to clock out: ${error.message}`);
        }
    },

    // Get today's log - SIMPLIFIED VERSION (no complex query)
    async getTodayTimeLog(employeeId) {
        try {
            const today = new Date().toISOString().split('T')[0];
            
            // Get all logs for this employee
            const querySnapshot = await db.collection('timeLogs')
                .where('employeeId', '==', employeeId)
                .get();

            let todayLog = null;
            let latestClockIn = new Date(0);

            querySnapshot.forEach((doc) => {
                const logData = doc.data();
                
                // Check if this log is from today
                if (logData.date === today) {
                    const log = {
                        id: doc.id,
                        ...logData
                    };
                    
                    // Get the clock in time
                    const clockInTime = log.clockIn ? log.clockIn.toDate() : new Date(0);
                    
                    // Keep the most recent log for today
                    if (clockInTime > latestClockIn) {
                        todayLog = log;
                        latestClockIn = clockInTime;
                    }
                }
            });

            return todayLog;
            
        } catch (error) {
            console.error('Error getting today log:', error);
            return null;
        }
    },

    // Get employee's recent logs - SIMPLIFIED VERSION
    async getEmployeeTimeLogs(employeeId, limit = 10) {
        try {
            // Get all logs for this employee
            const querySnapshot = await db.collection('timeLogs')
                .where('employeeId', '==', employeeId)
                .get();

            const logs = [];
            querySnapshot.forEach((doc) => {
                logs.push({
                    id: doc.id,
                    ...doc.data()
                });
            });

            // Sort by clockIn date (newest first) - client-side sorting
            logs.sort((a, b) => {
                const dateA = a.clockIn ? a.clockIn.toDate() : new Date(0);
                const dateB = b.clockIn ? b.clockIn.toDate() : new Date(0);
                return dateB - dateA; // Newest first
            });

            // Return limited number of logs
            return logs.slice(0, limit);
            
        } catch (error) {
            console.error('Error getting employee logs:', error);
            throw error;
        }
    },

    // Get all time logs (for admin) - SIMPLIFIED VERSION
    async getAllTimeLogs(startDate = null, endDate = null) {
        try {
            // Get all logs
            const querySnapshot = await db.collection('timeLogs').get();
            const logs = [];
            
            querySnapshot.forEach((doc) => {
                logs.push({
                    id: doc.id,
                    ...doc.data()
                });
            });

            // Apply date range filter client-side if provided
            let filteredLogs = logs;
            if (startDate && endDate) {
                filteredLogs = logs.filter(log => {
                    const logDate = log.date;
                    return logDate >= startDate && logDate <= endDate;
                });
            }

            // Sort by clockIn date (newest first) - client-side sorting
            filteredLogs.sort((a, b) => {
                const dateA = a.clockIn ? a.clockIn.toDate() : new Date(0);
                const dateB = b.clockIn ? b.clockIn.toDate() : new Date(0);
                return dateB - dateA; // Newest first
            });

            return filteredLogs;
            
        } catch (error) {
            console.error('Error getting all logs:', error);
            throw error;
        }
    },

    // Get active employees - SIMPLIFIED VERSION
    async getActiveEmployees() {
        try {
            // Get all logs
            const querySnapshot = await db.collection('timeLogs').get();
            const activeEmployees = [];
            
            querySnapshot.forEach((doc) => {
                const logData = doc.data();
                
                // Filter for active logs client-side
                if (logData.status === 'Clocked In') {
                    activeEmployees.push({
                        id: doc.id,
                        ...logData
                    });
                }
            });

            // Sort by clockIn date (newest first) - client-side sorting
            activeEmployees.sort((a, b) => {
                const dateA = a.clockIn ? a.clockIn.toDate() : new Date(0);
                const dateB = b.clockIn ? b.clockIn.toDate() : new Date(0);
                return dateB - dateA; // Newest first
            });

            return activeEmployees;
            
        } catch (error) {
            console.error('Error getting active employees:', error);
            throw error;
        }
    },

    // Check if didn't clock out yesterday - SIMPLIFIED VERSION
    async checkYesterdayClockOut(employeeId) {
        try {
            const yesterday = new Date();
            yesterday.setDate(yesterday.getDate() - 1);
            const yesterdayDate = yesterday.toISOString().split('T')[0];

            // Get all logs for this employee
            const querySnapshot = await db.collection('timeLogs')
                .where('employeeId', '==', employeeId)
                .get();

            let missedClockOut = false;
            
            querySnapshot.forEach((doc) => {
                const logData = doc.data();
                
                // Check client-side if there's an unclocked log from yesterday
                if (logData.date === yesterdayDate && logData.status === 'Clocked In') {
                    missedClockOut = true;
                }
            });

            return missedClockOut;
            
        } catch (error) {
            console.error('Error checking yesterday clock out:', error);
            return false;
        }
    },

    // Export to Excel data - SIMPLIFIED VERSION
    async exportTimeLogsToExcel(startDate, endDate) {
        try {
            // Get filtered logs
            const logs = await this.getAllTimeLogs(startDate, endDate);
            
            // Prepare data for Excel
            const data = logs.map(log => {
                const clockInTime = log.clockIn ? log.clockIn.toDate() : null;
                const clockOutTime = log.clockOut ? log.clockOut.toDate() : null;
                
                return {
                    'Employee ID': log.employeeId,
                    'Employee Name': log.employeeName,
                    'Department': log.department,
                    'Position': log.position,
                    'Date': log.date,
                    'Clock In': clockInTime ? clockInTime.toLocaleTimeString('en-US', { hour12: false }) : 'N/A',
                    'Clock Out': clockOutTime ? clockOutTime.toLocaleTimeString('en-US', { hour12: false }) : 'N/A',
                    'Duration (hours)': log.duration || 0,
                    'Status': log.status,
                    'Undertime': log.undertime ? 'Yes' : 'No',
                    'Overtime': log.overtime ? 'Yes' : 'No',
                    'Auto Clock Out': log.autoClockOut ? 'Yes' : 'No',
                    'Location': log.location || 'N/A'
                };
            });

            return data;
            
        } catch (error) {
            console.error('Export error:', error);
            throw error;
        }
    },

    // Simple client-side check for 24-hour auto clock-out
    async checkAutoClockOut(employeeId) {
        try {
            const todayLog = await this.getTodayTimeLog(employeeId);
            
            if (todayLog && todayLog.status === 'Clocked In') {
                const clockInTime = todayLog.clockIn.toDate();
                const now = new Date();
                const durationHours = (now - clockInTime) / (1000 * 60 * 60);
                
                // If more than 24 hours
                if (durationHours >= 24) {
                    // Auto clock out
                    await this.clockOut(todayLog.id, employeeId);
                    
                    return {
                        autoClockOut: true,
                        duration: durationHours,
                        message: 'Automatically clocked out after 24 hours'
                    };
                }
            }
            
            return { autoClockOut: false };
            
        } catch (error) {
            console.error('Auto clock-out check error:', error);
            return { autoClockOut: false };
        }
    },

    // Additional helper method for stats
    async getEmployeeStats(employeeId) {
        try {
            const logs = await this.getEmployeeTimeLogs(employeeId, 100);
            
            // Calculate weekly hours (last 7 days)
            const oneWeekAgo = new Date();
            oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
            const weekAgoDate = oneWeekAgo.toISOString().split('T')[0];
            
            // Calculate monthly hours (last 30 days)
            const oneMonthAgo = new Date();
            oneMonthAgo.setDate(oneMonthAgo.getDate() - 30);
            const monthAgoDate = oneMonthAgo.toISOString().split('T')[0];
            
            let weeklyHours = 0;
            let monthlyHours = 0;
            let totalHours = 0;
            
            logs.forEach(log => {
                if (log.duration) {
                    totalHours += log.duration;
                    
                    // Check if within last month
                    if (log.date >= monthAgoDate) {
                        monthlyHours += log.duration;
                    }
                    
                    // Check if within last week
                    if (log.date >= weekAgoDate) {
                        weeklyHours += log.duration;
                    }
                }
            });
            
            return {
                weeklyHours: parseFloat(weeklyHours.toFixed(2)),
                monthlyHours: parseFloat(monthlyHours.toFixed(2)),
                totalHours: parseFloat(totalHours.toFixed(2)),
                totalLogs: logs.length
            };
            
        } catch (error) {
            console.error('Error getting stats:', error);
            return {
                weeklyHours: 0,
                monthlyHours: 0,
                totalHours: 0,
                totalLogs: 0
            };
        }
    },

    // Get employee count
    async getEmployeeCount() {
        try {
            const employees = await this.getAllEmployees();
            return employees.length;
        } catch (error) {
            console.error('Error getting employee count:', error);
            return 0;
        }
    }
};

// Initialize
console.log('Time Tracker Service Initialized - With Employee Management');

// Make service available globally
window.timeTrackerService = timeTrackerService;