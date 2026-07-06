// Chart logic for dashboard
document.addEventListener('DOMContentLoaded', () => {
    const ctx = document.getElementById('activityChart');
    if(ctx) {
        // Apply theme colors to chart
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        const textColor = isDark ? '#CBD5E0' : '#4A5568';
        const gridColor = isDark ? '#2D3748' : '#E2E8F0';

        new Chart(ctx, {
            type: 'bar',
            data: {
                labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
                datasets: [{
                    label: 'Plastic (kg)',
                    data: [1.2, 0.8, 1.5, 0.5, 2.0, 3.5, 3.0],
                    backgroundColor: '#48BB78',
                    borderRadius: 4
                },
                {
                    label: 'Paper/Cardboard (kg)',
                    data: [0.5, 1.0, 0.5, 1.2, 0.8, 1.5, 1.0],
                    backgroundColor: '#63B3ED',
                    borderRadius: 4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        labels: {
                            color: textColor
                        }
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        grid: {
                            color: gridColor
                        },
                        ticks: {
                            color: textColor
                        }
                    },
                    x: {
                        grid: {
                            display: false
                        },
                        ticks: {
                            color: textColor
                        }
                    }
                }
            }
        });
    }
});
