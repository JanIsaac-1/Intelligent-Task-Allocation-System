import React, { useState, useEffect } from 'react';
import {
  AgentProfile,
  Task,
  AllocationWeights,
  SystemLog,
  SystemUser,
  AlgorithmPolicy,
  Role,
  AuthUser,
} from './types';
import {
  DEFAULT_ALGORITHM_POLICY,
  DEFAULT_ALLOCATION_WEIGHTS,
  PresetConfig,
} from './data/config';
import { Navbar, ActiveTab } from './components/Navbar';
import { AdminDashboard } from './components/views/AdminDashboard';
import { AgentMobileView } from './components/views/AgentMobileView';
import { TaskRequesterView } from './components/views/TaskRequesterView';
import { AnalyticsView } from './components/views/AnalyticsView';
import { AdminPortalView } from './components/views/AdminPortalView';
import { LoginView } from './components/views/LoginView';
import {
  fetchTasks,
  fetchAgents,
  fetchUsers,
  fetchLogs,
  createTask,
  assignAgentToTask,
  reassignTask,
  updateTaskStatus,
  updateAgentLocation,
  toggleAgentAvailability,
  updateAgentProfile,
  createAgentProfile,
  updateUserStatusApi,
  approveUserApi,
  createSystemUserApi,
  CreateSystemUserInput,
  apiDenyUser,
  apiResetUserPassword,
  apiToggleUserLockout,
  apiUpdateAgentShift,
  apiFetchSecuritySettings,
  apiUpdateMasterKey,
} from './services/api';
import { reverseGeocodeLocation } from './utils/geo';

export const App: React.FC = () => {
  // Authentication session state
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => {
    try {
      const saved = localStorage.getItem('geotask_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    try {
      const saved = localStorage.getItem('geotask_user');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.role === 'agent') return 'agent';
        if (parsed.role === 'requester') return 'requester';
      }
    } catch {}
    return 'admin';
  });

  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [weights, setWeights] = useState<AllocationWeights>(() => {
    try {
      const saved = localStorage.getItem('geotask_weights');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed.wSkill === 'number' && typeof parsed.wProximity === 'number' && typeof parsed.wWorkload === 'number') {
          return parsed;
        }
      }
    } catch {}
    return DEFAULT_ALLOCATION_WEIGHTS;
  });
  const [systemUsers, setSystemUsers] = useState<SystemUser[]>([]);
  const [policy, setPolicy] = useState<AlgorithmPolicy>(() => {
    try {
      const saved = localStorage.getItem('geotask_policy');
      if (saved) return { ...DEFAULT_ALGORITHM_POLICY, ...JSON.parse(saved) };
    } catch {}
    return DEFAULT_ALGORITHM_POLICY;
  });
  const [logs, setLogs] = useState<SystemLog[]>([]);

  useEffect(() => {
    try {
      localStorage.setItem('geotask_weights', JSON.stringify(weights));
    } catch {}
  }, [weights]);

  useEffect(() => {
    try {
      localStorage.setItem('geotask_policy', JSON.stringify(policy));
    } catch {}
  }, [policy]);

  const addLog = (action: string, details: string, type: SystemLog['type'] = 'info') => {
    const newLog: SystemLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      action,
      details,
      type,
    };
    setLogs((prev) => [newLog, ...prev]);
  };

  // Hydrate initial data from local PostgreSQL database
  useEffect(() => {
    let isMounted = true;
    const hydrateFromBackend = async () => {
      try {
        const [backendTasks, backendAgents, backendUsers, backendLogs] = await Promise.all([
          fetchTasks(),
          fetchAgents(),
          fetchUsers(),
          fetchLogs(),
        ]);
        if (!isMounted) return;
        setTasks(backendTasks || []);
        setAgents(backendAgents || []);
        setSystemUsers(backendUsers || []);
        if (backendLogs && backendLogs.length > 0) {
          setLogs(backendLogs);
        }

        // Asynchronously resolve physical address names only for technicians missing a saved street address
        if (backendAgents && backendAgents.length > 0) {
          backendAgents.forEach(async (ag) => {
            const existingAddr = (ag.currentLocation?.addressName || '').trim();
            const needsGeocode = !existingAddr || existingAddr === 'Nairobi Metro' || existingAddr === 'Unknown Location';
            if (needsGeocode && ag.currentLocation?.lat && ag.currentLocation?.lng) {
              const realAddr = await reverseGeocodeLocation(
                ag.currentLocation.lat,
                ag.currentLocation.lng
              );
              if (isMounted && realAddr && !realAddr.startsWith('Site (')) {
                setAgents((prev) =>
                  prev.map((a) =>
                    a.id === ag.id
                      ? {
                          ...a,
                          currentLocation: {
                            ...a.currentLocation,
                            addressName: realAddr,
                          },
                        }
                      : a
                  )
                );
              }
            }
          });
        }

        addLog(
          'Database Synchronized',
          `PostgreSQL connected: loaded ${backendTasks?.length || 0} tasks, ${backendAgents?.length || 0} technicians, and ${backendUsers?.length || 0} system users.`,
          'success'
        );
      } catch (err) {
        console.warn('Backend server offline or initializing:', err);
      }
    };

    hydrateFromBackend();

    // Background polling every 10 seconds to sync live GPS telemetry, users, and work orders
    const pollTimer = setInterval(async () => {
      try {
        const [freshAgents, freshUsers, freshTasks] = await Promise.all([
          fetchAgents(),
          fetchUsers(),
          fetchTasks(),
        ]);
        if (!isMounted) return;
        if (freshAgents && freshAgents.length > 0) setAgents(freshAgents);
        if (freshUsers) setSystemUsers(freshUsers);
        if (freshTasks) setTasks(freshTasks);
      } catch (err) {
        // background poll failure is non-critical
      }
    }, 10000);

    return () => {
      isMounted = false;
      clearInterval(pollTimer);
    };
  }, []);

  // Refresh users list immediately whenever switching into Admin Portal or Dashboard
  useEffect(() => {
    if (activeTab === 'admin-portal' || activeTab === 'admin') {
      fetchUsers().then((users) => {
        if (users) setSystemUsers(users);
      }).catch(() => {});
    }
  }, [activeTab]);

  // Handle successful login
  const handleLoginSuccess = (user: AuthUser, agentProfileId?: number | string) => {
    const userWithAgent: AuthUser = {
      ...user,
      agentProfileId: agentProfileId || user.agentProfileId,
    };
    setCurrentUser(userWithAgent);
    try {
      localStorage.setItem('geotask_user', JSON.stringify(userWithAgent));
    } catch (e) {
      console.error('Failed to save session to localStorage', e);
    }

    if (user.role === 'agent') {
      setActiveTab('agent');
    } else if (user.role === 'requester') {
      setActiveTab('requester');
    } else {
      setActiveTab('admin');
    }

    addLog(
      'Session Authenticated',
      `${user.fullName} signed in as '${user.role.toUpperCase()}'.`,
      'success'
    );

    // Refresh users, tasks, and agents immediately upon login so pending approvals are current
    Promise.all([fetchUsers(), fetchTasks(), fetchAgents()])
      .then(([freshUsers, freshTasks, freshAgents]) => {
        if (freshUsers) setSystemUsers(freshUsers);
        if (freshTasks) setTasks(freshTasks);
        if (freshAgents && freshAgents.length > 0) setAgents(freshAgents);
      })
      .catch(() => {});
  };

  // Handle logout
  const handleLogout = () => {
    try {
      localStorage.removeItem('geotask_user');
    } catch {}
    setCurrentUser(null);
    setActiveTab('admin');
    addLog('Session Terminated', 'User logged out successfully.', 'info');
  };

  // Handle task assignment by allocation engine or admin override
  const handleAssignTask = (taskId: string, agentId: string, score: number, breakdown?: { sSkill: number; sProx: number; sWork: number }) => {
    const targetTask = tasks.find((t) => t.id === taskId);
    const targetAgent = agents.find((a) => a.id === agentId);
    if (!targetTask || !targetAgent) return;

    // Optimistic UI update
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId ? { ...t, status: 'assigned', assignedAgentId: agentId } : t
      )
    );

    setAgents((prev) =>
      prev.map((a) =>
        a.id === agentId
          ? {
              ...a,
              activeTaskCount: a.activeTaskCount + 1,
              availability: a.activeTaskCount + 1 >= policy.maxActiveTasksPerAgent ? 'busy' : 'available',
            }
          : a
      )
    );

    addLog(
      'Task Dispatched',
      `'${targetTask.title}' (${targetTask.category}) assigned to ${targetAgent.name} (Score: ${(score * 100).toFixed(1)}%).`,
      'success'
    );

    // Sync with PostgreSQL backend
    if (!isNaN(Number(taskId)) && !isNaN(Number(agentId))) {
      assignAgentToTask(taskId, agentId, score, breakdown).catch((err) =>
        console.warn('Backend assignAgentToTask sync error:', err)
      );
    }
  };

  // Handle task reassignment / unassign
  const handleReassignTask = (taskId: string) => {
    const targetTask = tasks.find((t) => t.id === taskId);
    if (!targetTask || !targetTask.assignedAgentId) return;

    const previousAgentId = targetTask.assignedAgentId;

    // Optimistic UI update
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId ? { ...t, status: 'pending', assignedAgentId: undefined } : t
      )
    );

    setAgents((prev) =>
      prev.map((a) =>
        a.id === previousAgentId
          ? {
              ...a,
              activeTaskCount: Math.max(0, a.activeTaskCount - 1),
              availability: 'available',
            }
          : a
      )
    );

    addLog(
      'Task Reset',
      `'${targetTask.title}' moved back to pending dispatch queue by administrator.`,
      'warning'
    );

    // Sync with PostgreSQL backend
    if (!isNaN(Number(taskId))) {
      reassignTask(taskId).catch((err) =>
        console.warn('Backend reassignTask sync error:', err)
      );
    }
  };

  // Update task status from agent mobile view (e.g. In Progress, Completed)
  const handleUpdateTaskStatus = (taskId: string, status: Task['status']) => {
    const targetTask = tasks.find((t) => t.id === taskId);
    if (!targetTask) return;

    // Optimistic UI update
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, status } : t))
    );

    if (status === 'completed' && targetTask.assignedAgentId) {
      setAgents((prev) =>
        prev.map((a) =>
          a.id === targetTask.assignedAgentId
            ? {
                ...a,
                activeTaskCount: Math.max(0, a.activeTaskCount - 1),
                completedTasksCount: a.completedTasksCount + 1,
                availability: 'available',
              }
            : a
        )
      );

      addLog(
        'Task Resolved',
        `'${targetTask.title}' marked as COMPLETED by field technician.`,
        'success'
      );
    } else if (status === 'cancelled') {
      addLog(
        'Work Order Cancelled',
        `'${targetTask.title}' was cancelled.`,
        'warning'
      );
    } else {
      addLog(
        'Status Updated',
        `'${targetTask.title}' transitioned to '${status.toUpperCase()}'.`,
        'info'
      );
    }

    // Sync with PostgreSQL backend
    if (!isNaN(Number(taskId))) {
      updateTaskStatus(taskId, status).catch((err) =>
        console.warn('Backend updateTaskStatus sync error:', err)
      );
    }
  };

  // Add new agent & persist to PostgreSQL with SBERT vector
  const handleAddAgent = async (newAgent: AgentProfile & { password?: string }) => {
    const { password, ...cleanAgent } = newAgent;
    setAgents((prev) => [cleanAgent, ...prev]);
    addLog(
      'Technician Enrolled',
      `Profile registered for ${cleanAgent.name} (${cleanAgent.title}) with ${cleanAgent.skills.length} extracted skills.`,
      'success'
    );

    try {
      const savedAgent = await createAgentProfile({
        name: cleanAgent.name,
        email: cleanAgent.email,
        ...(password ? { password } : {}),
        phone: cleanAgent.phone,
        title: cleanAgent.title,
        domain: cleanAgent.domain,
        experienceYears: cleanAgent.experienceYears,
        skills: cleanAgent.skills,
        certifications: cleanAgent.certifications,
        bio: cleanAgent.bio,
        lat: cleanAgent.currentLocation.lat,
        lng: cleanAgent.currentLocation.lng,
        addressName: cleanAgent.currentLocation.addressName,
      });
      setAgents((prev) =>
        prev.map((a) => (a.id === cleanAgent.id ? savedAgent : a))
      );
      fetchUsers().then((users) => users && setSystemUsers(users)).catch(() => {});
    } catch (err) {
      console.warn('Could not persist enrolled agent to PostgreSQL:', err);
    }
  };

  // Update existing technician profile
  const handleUpdateAgent = async (updatedAgent: AgentProfile) => {
    // 1. Optimistic UI update
    setAgents((prev) =>
      prev.map((a) => (a.id === updatedAgent.id ? updatedAgent : a))
    );

    addLog(
      'Technician Profile Modified',
      `Admin updated profile for ${updatedAgent.name} (${updatedAgent.title}) with ${updatedAgent.skills.length} skills and ${updatedAgent.certifications.length} licenses.`,
      'info'
    );

    // 2. Sync with PostgreSQL backend
    if (!isNaN(Number(updatedAgent.id))) {
      try {
        await updateAgentProfile(updatedAgent.id, updatedAgent);
      } catch (err) {
        console.warn('Backend updateAgentProfile sync error:', err);
      }
    }
  };

  // Toggle availability
  const handleToggleAgentAvailability = (agentId: string) => {
    let nextState: AgentProfile['availability'] = 'available';

    setAgents((prev) =>
      prev.map((a) => {
        if (a.id !== agentId) return a;
        nextState =
          a.availability === 'available'
            ? 'busy'
            : a.availability === 'busy'
            ? 'offline'
            : 'available';
        return { ...a, availability: nextState };
      })
    );

    // Sync with PostgreSQL backend
    if (!isNaN(Number(agentId))) {
      toggleAgentAvailability(agentId, nextState).catch((err) =>
        console.warn('Backend toggleAgentAvailability sync error:', err)
      );
    }
  };

  // Simulate GPS coordinates movement
  const handleSimulateGpsMovement = (agentId: string) => {
    const targetAgent = agents.find((a) => a.id === agentId);
    if (!targetAgent) return;

    const applyCoordinates = async (lat: number, lng: number, source: string) => {
      // 1. Immediately apply coordinates for prompt responsiveness
      setAgents((prev) =>
        prev.map((a) =>
          a.id === agentId
            ? {
                ...a,
                currentLocation: {
                  ...a.currentLocation,
                  lat,
                  lng,
                },
                lastUpdated: `Live ${source}`,
              }
            : a
        )
      );

      // 2. Sync with PostgreSQL backend immediately
      if (!isNaN(Number(agentId))) {
        updateAgentLocation(agentId, lat, lng).catch((err) =>
          console.warn('Backend updateAgentLocation sync error:', err)
        );
      }

      // 3. Resolve human-readable address name from Nominatim
      try {
        const resolvedAddress = await reverseGeocodeLocation(lat, lng);
        setAgents((prev) =>
          prev.map((a) =>
            a.id === agentId
              ? {
                  ...a,
                  currentLocation: {
                    ...a.currentLocation,
                    lat,
                    lng,
                    addressName: resolvedAddress,
                  },
                }
              : a
          )
        );

        // Persist newly resolved physical address to PostgreSQL backend
        if (!isNaN(Number(agentId))) {
          updateAgentLocation(agentId, lat, lng, resolvedAddress).catch((err) =>
            console.warn('Backend updateAgentLocation sync error:', err)
          );
        }

        addLog(
          'GPS Beacon Transmitted',
          `Technician ${targetAgent.name} located at ${resolvedAddress} [${source}].`,
          'info'
        );
      } catch {
        addLog(
          'GPS Beacon Transmitted',
          `Technician ${targetAgent.name} updated coordinates to [${lat}, ${lng}] (${source}).`,
          'info'
        );
      }
    };

    // Attempt real browser / device geolocation first
    if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const liveLat = parseFloat(pos.coords.latitude.toFixed(5));
          const liveLng = parseFloat(pos.coords.longitude.toFixed(5));
          applyCoordinates(liveLat, liveLng, 'Device GPS');
        },
        (err) => {
          console.info('Device GPS unavailable or permission declined; using simulated GPS delta:', err.message);
          const latDelta = (Math.random() - 0.5) * 0.005;
          const lngDelta = (Math.random() - 0.5) * 0.005;
          const updatedLat = parseFloat((targetAgent.currentLocation.lat + latDelta).toFixed(5));
          const updatedLng = parseFloat((targetAgent.currentLocation.lng + lngDelta).toFixed(5));
          applyCoordinates(updatedLat, updatedLng, 'Simulated Ping');
        },
        { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
      );
    } else {
      const latDelta = (Math.random() - 0.5) * 0.005;
      const lngDelta = (Math.random() - 0.5) * 0.005;
      const updatedLat = parseFloat((targetAgent.currentLocation.lat + latDelta).toFixed(5));
      const updatedLng = parseFloat((targetAgent.currentLocation.lng + lngDelta).toFixed(5));
      applyCoordinates(updatedLat, updatedLng, 'Simulated Ping');
    }
  };

  // Create new task
  const handleCreateTask = async (newTask: Task): Promise<Task> => {
    setTasks((prev) => [newTask, ...prev]);
    addLog(
      'Task Submitted',
      `New request '${newTask.title}' received from ${newTask.requesterName || 'Requester'}.`,
      'info'
    );

    // Sync with PostgreSQL backend & retrieve SBERT auto-detected domain/skills
    try {
      const saved = await createTask({
        title: newTask.title,
        description: newTask.description,
        category: newTask.category,
        requiredSkills: newTask.requiredSkills,
        priority: newTask.priority,
        lat: newTask.location.lat,
        lng: newTask.location.lng,
        addressName: newTask.location.addressName,
        requesterId: newTask.requesterId || currentUser?.id,
      });

      const syncedTask: Task = {
        ...newTask,
        id: String(saved.id),
        category: saved.category || newTask.category,
        requiredSkills: saved.requiredSkills?.length ? saved.requiredSkills : newTask.requiredSkills,
        requesterId: saved.requesterId || newTask.requesterId || (currentUser?.id ? String(currentUser.id) : undefined),
      };

      setTasks((prev) =>
        prev.map((t) => (t.id === newTask.id ? syncedTask : t))
      );
      return syncedTask;
    } catch (err) {
      console.warn('Could not persist task to backend, keeping local state:', err);
      return newTask;
    }
  };

  // Add system user (persisted to PostgreSQL backend)
  const handleAddUser = async (payload: CreateSystemUserInput): Promise<SystemUser> => {
    const savedUser = await createSystemUserApi(payload);
    setSystemUsers((prev) => [savedUser, ...prev.filter((u) => u.id !== savedUser.id)]);
    addLog(
      'User Account Provisioned',
      `Administrator created ${savedUser.role.toUpperCase()} account for ${savedUser.fullName} (${savedUser.email}).`,
      'success'
    );
    if (savedUser.role === 'agent') {
      fetchAgents().then((list) => list && setAgents(list)).catch(() => {});
    }
    return savedUser;
  };

  // Update user status & approvals
  const handleUpdateUserStatus = (userId: string, status: SystemUser['status']) => {
    setSystemUsers((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, status } : u))
    );
    const user = systemUsers.find((u) => u.id === userId);
    addLog(
      status === 'active' ? 'User Registration Approved' : 'User Status Changed',
      `User ${user?.fullName || userId} status set to '${status.toUpperCase()}'.`,
      status === 'active' ? 'success' : 'warning'
    );

    // Sync with PostgreSQL backend
    if (!isNaN(Number(userId))) {
      updateUserStatusApi(userId, status)
        .then(() => {
          // If a technician was approved, re-fetch agents so they appear on dispatcher map
          fetchAgents().then(setAgents).catch(() => {});
        })
        .catch((err) => console.warn('Backend updateUserStatusApi sync error:', err));
    }
  };

  // Update user role
  const handleUpdateUserRole = (userId: string, role: Role) => {
    setSystemUsers((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, role } : u))
    );
  };

  // Approve pending user registration
  const handleApproveUser = async (userId: string) => {
    try {
      await approveUserApi(userId);
      setSystemUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, status: 'active' } : u))
      );
      const user = systemUsers.find((u) => u.id === userId);
      addLog(
        'User Registration Approved',
        `User ${user?.fullName || userId} (${user?.role}) has been approved and activated.`,
        'success'
      );
      const updatedAgents = await fetchAgents();
      setAgents(updatedAgents || []);
    } catch (err: any) {
      console.error('Failed to approve user:', err);
      alert(err.message || 'Failed to approve user');
    }
  };

  // Deny / Reject user registration
  const handleDenyUser = async (userId: string, reason?: string, deleteAccount?: boolean) => {
    try {
      const res = await apiDenyUser(userId, reason, deleteAccount);
      if (deleteAccount || res?.deleted) {
        setSystemUsers((prev) => prev.filter((u) => u.id !== userId));
        addLog('Registration Purged', `Registration request #${userId} was deleted from database.`, 'warning');
      } else {
        setSystemUsers((prev) =>
          prev.map((u) => (u.id === userId ? { ...u, status: 'rejected' } : u))
        );
        addLog('Registration Denied', `Registration request #${userId} was rejected. Reason: ${reason || 'Denied by admin'}`, 'warning');
      }
    } catch (err: any) {
      console.error('Failed to deny user:', err);
      alert(err.message || 'Failed to deny user');
    }
  };

  // Reset user password
  const handleResetPassword = async (userId: string, newPassword: string, unlock?: boolean) => {
    try {
      await apiResetUserPassword(userId, newPassword, unlock);
      if (unlock) {
        setSystemUsers((prev) =>
          prev.map((u) => (u.id === userId ? { ...u, status: 'active' } : u))
        );
      }
      const user = systemUsers.find((u) => u.id === userId);
      addLog('Password Reset', `Administrator reset credentials for ${user?.fullName || userId}.`, 'info');
    } catch (err: any) {
      console.error('Failed to reset password:', err);
      throw err;
    }
  };

  // Toggle account lockout
  const handleToggleLockout = async (userId: string, lock: boolean) => {
    try {
      await apiToggleUserLockout(userId, lock);
      const targetStatus = lock ? 'locked' : 'active';
      setSystemUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, status: targetStatus } : u))
      );
      const user = systemUsers.find((u) => u.id === userId);
      addLog(
        lock ? 'Account Locked' : 'Account Restored',
        `Account for ${user?.fullName || userId} is now ${targetStatus.toUpperCase()}.`,
        lock ? 'warning' : 'success'
      );
    } catch (err: any) {
      console.error('Failed to toggle lockout:', err);
      alert(err.message || 'Failed to update lockout state');
    }
  };

  // Update technician shift
  const handleUpdateAgentShift = async (
    agentId: string,
    shift: { shiftName?: string; shiftStart?: string; shiftEnd?: string; isOnCall?: boolean }
  ) => {
    try {
      const updated = await apiUpdateAgentShift(agentId, shift);
      setAgents((prev) =>
        prev.map((a) =>
          a.id === agentId
            ? {
                ...a,
                shiftName: updated.shift_name,
                shiftStart: updated.shift_start,
                shiftEnd: updated.shift_end,
                isOnCall: Boolean(updated.is_on_call),
              }
            : a
        )
      );
      addLog(
        'Work Shift Updated',
        `Work schedule for technician #${agentId} updated to ${shift.shiftName || 'custom'}.`,
        'info'
      );
    } catch (err: any) {
      console.error('Failed to update shift:', err);
      throw err;
    }
  };

  // Apply algorithm preset
  const handleApplyPreset = (preset: PresetConfig) => {
    setWeights(preset.weights);
    addLog(
      'Optimization Preset Applied',
      `Global allocation weights updated to '${preset.name}' (S:${preset.weights.wSkill}, P:${preset.weights.wProximity}, W:${preset.weights.wWorkload}).`,
      'success'
    );
  };

  // Update policy
  const handleUpdatePolicy = (newPolicy: AlgorithmPolicy) => {
    setPolicy(newPolicy);
    addLog(
      'Policy Thresholds Updated',
      `Max Radius: ${newPolicy.maxProximityRadiusKm}km, Max Concurrent: ${newPolicy.maxActiveTasksPerAgent}, Ping: ${newPolicy.gpsPingIntervalSec}s.`,
      'info'
    );
  };

  // If user is not authenticated, render LoginView
  if (!currentUser) {
    return (
      <LoginView
        onLoginSuccess={handleLoginSuccess}
        onRegistered={() => {
          fetchUsers().then((users) => {
            if (users) setSystemUsers(users);
          }).catch(() => {});
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex flex-col font-sans">
      <Navbar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        agents={agents}
        tasks={tasks}
        systemUsers={systemUsers}
        currentUser={currentUser}
        onLogout={handleLogout}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto p-4 lg:p-6">
        {activeTab === 'admin' && (
          <AdminDashboard
            agents={agents}
            tasks={tasks}
            weights={weights}
            policy={policy}
            onWeightsChange={setWeights}
            onAssignTask={handleAssignTask}
            onAddAgent={handleAddAgent}
            onUpdateAgent={handleUpdateAgent}
            onToggleAgentAvailability={handleToggleAgentAvailability}
            onReassignTask={handleReassignTask}
            onSimulateGpsMovement={handleSimulateGpsMovement}
          />
        )}

        {activeTab === 'agent' && (
          <AgentMobileView
            agents={agents}
            tasks={tasks}
            currentUser={currentUser}
            onUpdateTaskStatus={handleUpdateTaskStatus}
            onSimulateGpsMovement={handleSimulateGpsMovement}
            onToggleAvailability={handleToggleAgentAvailability}
          />
        )}

        {activeTab === 'requester' && (
          <TaskRequesterView
            tasks={tasks}
            agents={agents}
            currentUser={currentUser}
            onCreateTask={handleCreateTask}
            onUpdateTaskStatus={handleUpdateTaskStatus}
            onNavigateToAdmin={() => setActiveTab('admin')}
          />
        )}

        {activeTab === 'admin-portal' && (
          <AdminPortalView
            systemUsers={systemUsers}
            agents={agents}
            onAddUser={handleAddUser}
            onAddAgent={handleAddAgent}
            onUpdateUserStatus={handleUpdateUserStatus}
            onUpdateUserRole={handleUpdateUserRole}
            onApproveUser={handleApproveUser}
            onDenyUser={handleDenyUser}
            onResetPassword={handleResetPassword}
            onToggleLockout={handleToggleLockout}
            onUpdateAgentShift={handleUpdateAgentShift}
            currentWeights={weights}
            onApplyPreset={handleApplyPreset}
            policy={policy}
            onUpdatePolicy={handleUpdatePolicy}
          />
        )}

        {activeTab === 'analytics' && (
          <AnalyticsView
            agents={agents}
            tasks={tasks}
            logs={logs}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white py-3.5 px-6 text-center text-xs text-slate-500 font-medium">
        GeoTask Intelligent Operations Platform • Field Workforce & Location-Based Task Allocation System
      </footer>
    </div>
  );
};

export default App;
