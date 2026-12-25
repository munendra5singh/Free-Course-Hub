const allCoursesMasterData = [
    // --- 1. WEB DEVELOPMENT ---
    { 
        id: "course-html", 
        category: "Web Development", 
        name: "HTML5 Fundamentals", 
        img: "https://html.com/wp-content/uploads/html-hpg-featured-new.png", 
        desc: "Learn HTML from scratch and build structured web pages.", 
        link: "https://www.youtube.com/watch?v=ATpBuofe2Ro" 
    },
    { 
        id: "course-css", 
        category: "Web Development", 
        name: "CSS3 Styling & Layouts", 
        img: "https://media.licdn.com/dms/image/v2/C4D08AQEyDGpyHmRIdw/croft-frontend-shrinkToFit1024/croft-frontend-shrinkToFit1024/0/1597380712586?e=2147483647&v=beta&t=rJu54NyuU5F6jZBaCXi67npMyzWlbx23n1iXn-MSl7k", 
        desc: "Master modern CSS styling, flexbox, and responsive design.", 
        link: "https://www.youtube.com/playlist?list=PLpZx2hrNqQcFaUzMnjw94iYIEWqjvZDpt" 
    },
    { 
        id: "course-js", 
        category: ["Web Development", "Programming"], 
        name: "JavaScript Essentials", 
        img: "https://www.freecodecamp.org/news/content/images/2023/02/freeCodeCamp-Cover-2.png", 
        desc: "Master JavaScript fundamentals, DOM manipulation, and modern ES6+ features.", 
        link: "https://www.youtube.com/playlist?list=PLjpp5kBQLNTSvHo6Rp4Ky0X8x_MabmKye" 
    },
    
    // --- 2. AI & PROGRAMMING ---
    { 
        id: "course-python", 
        category: ["Data Analytics", "Programming"], 
        name: "Python Programming", 
        img: "https://images.unsplash.com/photo-1526379095098-d400fd0bf935?w=800", 
        desc: "A beginner-friendly guide to Python programming and core logic building.", 
        link: "https://edu.skillcourse.in/dashboard/course/17" 
    },
    { 
        id: "course-ai", 
        category: "AI", 
        name: "Artificial Intelligence", 
        img: "https://images.unsplash.com/photo-1677442136019-21780ecad995?w=800", 
        desc: "Explore core concepts of Artificial Intelligence and modern Machine Learning.", 
        link: "https://www.youtube.com/playlist?list=PLTukPelH6ee59Kt9WLEcR5Yea9uFZTuiO" 
    },
    { 
        id: "course-deeplearning", 
        category: "AI", 
        name: "Deep Learning Mastery", 
        img: "https://images.unsplash.com/photo-1507146426996-ef05306b995a?w=800", 
        desc: "Dive deep into artificial neural networks (ANN) and deep learning architectures.", 
        link: "https://www.youtube.com/playlist?list=PLPzjifo9TUNXh317odp5X_YUQouFgHIqX" 
    },
    { 
        id: "course-machinelearning", 
        category: "AI", 
        name: "Machine Learning Foundations", 
        img: "https://images.unsplash.com/photo-1527474305487-b87b222841cc?w=800", 
        desc: "Learn supervised and unsupervised machine learning algorithms with practical examples.", 
        link: "https://www.youtube.com/playlist?list=PLPzjifo9TUNXQ1LOMoBtCMiIe-gzjKB6H" 
    },
    { 
        id: "course-prompt-eng", 
        category: "AI", 
        name: "Prompt Engineering", 
        img: "https://sureshitacademy.com/wp-content/uploads/2025/08/AI-Prompt-Engineering.jpg", 
        desc: "Master effective prompt writing techniques to get optimal results from AI models.", 
        link: "https://youtube.com/playlist?list=PLyz4Eb45WBQ02Md7BiIO1sUsKTs8GcWKS&si=fe0NS7TfCxFT2UoB" 
    },

    // --- 3. DATA ANALYTICS & MS OFFICE ---
    { 
        id: "course-excel-adv", 
        category: ["Data Analytics", "MS Office"], 
        name: "Advanced Excel", 
        img: "https://images.unsplash.com/photo-1554224155-6726b3ff858f?w=800", 
        desc: "Master advanced formulas, pivot tables, and data analysis in Microsoft Excel.", 
        link: "https://www.youtube.com/playlist?list=PLHq_wPEVVWy0WMtrqkOENk-XeuKgu5A2q" 
    },
        { 
        id: "course-data-analytics", 
        category: ["Data Analytics",], 
        name: "Data Analytics", 
        img: "https://www.questionpro.com/blog/wp-content/uploads/2024/09/Data-Analyst.jpg", 
        desc: "Master advanced formulas, pivot tables, and data analysis in Data-Analyst .", 
        link: "https://www.youtube.com/playlist?list=PLUaB-1hjhk8FE_XZ87vPPSfHqb6OcM0cF" 
    },
    { 
        id: "course-excel-ai", 
        category: ["Data Analytics", "MS Office"], 
        name: "Excel with AI", 
        img: "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=800", 
        desc: "Supercharge your Excel workflows using AI tools and smart automation.", 
        link: "https://youtu.be/wGBKI6B945w?si=Mws2UM1n8WGSVIGv" 
    },
    { 
        id: "course-word", 
        category: "MS Office", 
        name: "Microsoft Word", 
        img: "https://images.unsplash.com/photo-1455390582262-044cdead277a?w=800", 
        desc: "Learn professional document formatting, styling, and word processing.", 
        link: "https://www.youtube.com/playlist?list=PLRQGNW3q__WkhDpHwdQ3buNntOX-gbsfI" 
    },
    { 
        id: "course-powerpoint", 
        category: "MS Office", 
        name: "Microsoft PowerPoint", 
        img: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQIwGFk9jTCkL5ejWwexn5CxogjCOogyTFllfE4RlS7oBmAWA3a-kliIQI&s=10", 
        desc: "Design impactful, high-quality presentations and visual slide decks.", 
        link: "https://www.youtube.com/playlist?list=PLRQGNW3q__WnRgxP7Zpw9OcV7eSSOgKBp" 
    },
    { 
        id: "course-powerbi", 
        category: ["Data Analytics", "MS Office"], 
        name: "Microsoft Power BI", 
        img: "https://images.unsplash.com/photo-1460925895917-afdab827c52f?w=800", 
        desc: "Build interactive business dashboards and transform data into actionable insights.", 
        link: "https://edu.skillcourse.in/login?returnTo=%2Fdashboard%2Fcourse%2F11" 
    },
        { 
        id: "course-sql_english", 
        category: ["Data Analytics"], 
        name: "SQL ENGLISH", 
        img: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQPQk0M2jqjdhDytCf0i5lpeF_6_95Mq1MHIe-lPDCrRQ&s=10", 
        desc: "Build interactive business dashboards and transform data into actionable insights", 
        link: "https://youtube.com/playlist?list=PLNcg_FV9n7qZY_2eAtUzEUulNjTJREhQe&si=5sL7O-WWbIad_80q" 
    },

    // --- 4. DATABASES ---
    { 
        id: "course-sql", 
        category: ["Data Analytics", "Database"], 
        name: "SQL Mastery", 
        img: "https://www.bitdegree.org/learn/storage/media/images/2312e5ff-0f2c-4a91-80eb-66098cef26a1.o.jpg", 
        desc: "Learn database querying, data manipulation, and table management with SQL.", 
        link: "https://www.youtube.com/playlist?list=PLUtiFxlb49snsLqN0HqZo8Z45f-7jiM1J" 
    },
    { 
        id: "course-mysql", 
        category: "Database", 
        name: "MySQL Database", 
        img: "https://studybullet.com/wp-content/uploads/2025/07/Complete-MySQL-Bootcamp-Learn-SQL-Step-by-Step.jpg", 
        desc: "Learn relational database design, query optimization, and management.", 
        link: "https://www.youtube.com/playlist?list=PLjVLYmrlmjGeyCPgdHL2vWmEGKxcpsC0E" 
    },
    { 
        id: "course-postgresql", 
        category: "Database", 
        name: "PostgreSQL", 
        img: "https://media.licdn.com/dms/image/v2/D4D0DAQFUA7sgw6jTfw/learning-public-crop_288_512/learning-public-crop_288_512/0/1690311691180?e=2147483647&v=beta&t=eckm-eP0bEDhrO7lNBk6zADJMGEOdJ4yKhf70748rQc", 
        desc: "Explore advanced enterprise-grade relational database architecture.", 
        link: "https://www.youtube.com/playlist?list=PLEtkoO2np9sx8zFYSL74633wZORnpTWY0" 
    },
    { 
        id: "course-mongodb", 
        category: "Database", 
        name: "MongoDB (NoSQL)", 
        img: "https://media.licdn.com/dms/image/v2/C560DAQFYT-OXtGVtSw/learning-public-crop_288_512/learning-public-crop_288_512/0/1652204728246?e=2147483647&v=beta&t=_Id4QEjmtVqtr2bUTN4vZv4XitfT-msK8_XVFyj_3-0", 
        desc: "Understand document-oriented NoSQL database design and operations.", 
        link: "https://www.youtube.com/playlist?list=PLA3GkZPtsafZydhN4nP0h7hw7PQuLsBv1" 
    },

    // --- 5. DESIGN & SOFT SKILLS ---
    { 
        id: "course-photoshop", 
        category: "Design", 
        name: "Adobe Photoshop", 
        img: "https://imgproxy.domestika.org/unsafe/w:1200/rs:fill/plain/src://blog-post-open-graph-covers/000/006/866/6866-original.png?1614010434", 
        desc: "Learn photo editing, image manipulation, and visual design from basic to advanced.", 
        link: "https://www.youtube.com/playlist?list=PLRQGNW3q__Wk8ztMHh4MrLe-RgnlBtE9T" 
    },
    { 
        id: "course-illustrator", 
        category: "Design", 
        name: "Adobe Illustrator", 
        img: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcROEVpo87c8Z--rFsX8hPzSBTuRuSyI3TN9Y9GvQ3CCQw&s=10", 
        desc: "Master vector graphics, logo design, and professional illustrations.", 
        link: "https://www.youtube.com/playlist?list=PL_Omxr2EB5TVo4jrp5_npjyFWptkDWsMH" 
    },
    { 
        id: "course-canva", 
        category: "Design", 
        name: "Canva for Beginners", 
        img: "https://skillzeera.org/wp-content/uploads/2024/07/Learn-Canva-Graphic-Design-Course-Online-2.webp", 
        desc: "Create stunning social media graphics, posters, and marketing visuals quickly.", 
        link: "https://youtube.com/playlist?list=PLjVLYmrlmjGcvBiUmkBQ5isfnBufjnAu3&si=QP1WaXB0A5mlemQQ" 
    },
    { 
        id: "course-communication", 
        category: "Soft Skills", 
        name: "Communication Skills", 
        img: "https://images.unsplash.com/photo-1515169067868-5387ec356754?w=800", 
        desc: "Enhance professional interpersonal communication and active listening skills.", 
        link: "https://www.youtube.com/playlist?list=PLXkl5QY3nXAHQUsBaOXraJPjbHh9E0DpX" 
    },
    { 
        id: "course-speaking", 
        category: "Soft Skills", 
        name: "Public Speaking Mastery", 
        img: "https://images.unsplash.com/photo-1475721027785-f74eccf877e2?w=800", 
        desc: "Overcome stage fear, master body language, and deliver persuasive speeches.", 
        link: "https://www.youtube.com/playlist?list=PLv9O1ieIsEgfbNVwPqWxlZq_JtKmnsubv" 
    },
    { 
        id: "course-english", 
        category: "Soft Skills", 
        name: "Spoken English", 
        img: "https://images.unsplash.com/photo-1522202176988-66273c2fd55f?w=800", 
        desc: "Improve English fluency, pronunciation, and everyday conversational confidence.", 
        link: "https://www.youtube.com/playlist?list=PLAX41TUzaphC09B9HFfEqOkwBqCk1yE9v" 
    },
    { 
        id: "course-resume", 
        category: "Career", 
        name: "Digital Resume Building", 
        img: "https://images.unsplash.com/photo-1586281380349-632531db7ed4?w=800", 
        desc: "Create modern, ATS-friendly digital resumes that stand out to recruiters.", 
        link: "https://www.youtube.com/watch?v=n7SBzreUYt0" 
    },

        { 
        id: "course-driving-licence", 
        category: "Career", 
        name: "learners Licence,Driving-licence", 
        img: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQst_P8KdAedVeJ2FqmFX3RB3zT-QUx04KD2b0Qf1mMUg&s=10", 
        desc: "Learner’s & Driving Licence: Apply online easily and get your licence hassle-free.", 
        link: "https://youtu.be/C-aKG7dnuU8?si=nYX0OebVwlZrpdV" 
    },
    
    // --- 6. ACADEMIC & SOCIAL SCIENCES ---
    { 
        id: "course-money-banking", 
        category: "ba", 
        name: "Money & Banking", 
        img: "https://imarticus.org/blog/wp-content/uploads/2024/07/money-and-banking-1200x675.jpg", 
        desc: "Understand monetary systems, commercial banking operations, and financial transactions.", 
        link: "https://youtube.com/playlist?list=PL-fORSyPTUELSJbl0YEsrvQjkoUqVeeXJ&si=vd7Ulwvv-Ce8hfr3" 
    },
{ 
    id: "course-economic-geography", 
    category: "ba", 
    name: "Economic Geography", 
    img: "https://i0.wp.com/govtcollegetholanur.com/wp-content/uploads/2025/05/geo.jpg", 
    desc: "Explore global economic activities, resource distribution, agricultural patterns, and industrial development.", 
    link: "https://youtube.com/playlist?list=PL5YWEqSxi0Dj8zmok3HihK7WEusSPGhUO&si=u9ATl2XoveE6gFmF" 
},
    { 
    id: "course-economic-development-policy-india", 
    category: "ba", 
    name: "Economic Development and Policy in India", 
    img: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRklSOPCu3_Sjb4EWuU1Sn7-pSHR5yv6-MZD9unsuY_Og&s=10", 
    desc: "Study India's economic policies, planning strategies, development models, and sector reforms.", 
    link: "https://youtube.com/playlist?list=PLqNlo8Q2X5G1dDfRQd8XKGUb-DETrYoo9&si=KR0jMFlzshjuSAXS" 
}
];
